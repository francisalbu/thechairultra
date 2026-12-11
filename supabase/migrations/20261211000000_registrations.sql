-- ============================================================
-- Inscrições thechair.24: tipos de bilhete, reserva de 15 min, dados e atletas.
-- O site (anon) nunca lê nem escreve nas tabelas: só chama as funções abaixo.
-- A reserva (reserve_ticket) só pode ser chamada pela Edge Function reserve-ticket,
-- que verifica o anti-bot e indica o IP de quem pede.
-- Preços, vagas e abertura das vendas mudam-se na tabela ticket_types (ou no dashboard);
-- os limites anti-abuso, na tabela registration_limits.
-- ============================================================

create table if not exists public.ticket_types (
  code         text primary key,
  team_size    integer not null check (team_size between 1 and 10),
  price_cents  integer not null check (price_cents >= 0),
  capacity     integer not null check (capacity >= 0),
  hold_minutes integer not null default 15 check (hold_minutes between 1 and 120),
  on_sale      boolean not null default false,
  sort         integer not null default 0
);

insert into public.ticket_types (code, team_size, price_cents, capacity, sort) values
  ('solo',  1,  8000, 180, 1),
  ('duo',   2, 15000, 100, 2),
  ('crew4', 4, 26000,  50, 3)
on conflict (code) do nothing;

create table if not exists public.registrations (
  id                 uuid primary key default gen_random_uuid(),
  token              uuid not null unique default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  ticket_type        text not null references public.ticket_types (code),
  men                integer not null check (men >= 0),
  women              integer not null check (women >= 0),
  price_cents        integer not null,
  status             text not null default 'hold' check (status in ('hold','paid','cancelled')),
  expires_at         timestamptz not null,
  lang               text check (lang is null or lang in ('en','pt')),
  buyer_first_name   text,
  buyer_last_name    text,
  buyer_email        text,
  buyer_phone        text,
  buyer_street       text,
  buyer_postal_code  text,
  buyer_city         text,
  buyer_country      text,
  accepted_privacy   boolean not null default false,
  accepted_terms     boolean not null default false,
  accepted_liability boolean not null default false,
  details_at         timestamptz,
  ip                 text
);

create index if not exists registrations_stock_idx
  on public.registrations (ticket_type, status, expires_at);
create index if not exists registrations_ip_idx
  on public.registrations (ip) where status = 'hold';

create table if not exists public.registration_athletes (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations (id) on delete cascade,
  position        integer not null,
  first_name      text not null,
  last_name       text not null,
  email           text not null,
  gender          text not null check (gender in ('male','female')),
  accepted_ticket_terms boolean not null default false,
  signature       text,          -- imagem PNG da assinatura (data URL)
  waiver_version  text,          -- versão do documento assinado
  signed_at       timestamptz,
  unique (registration_id, position)
);

-- ---------- Limites anti-abuso (uma única linha, editável) ----------
create table if not exists public.registration_limits (
  id                  boolean primary key default true check (id),
  max_holds_per_ip    integer not null default 5,   -- reservas por pagar, em simultâneo, por IP
  max_attempts_per_ip integer not null default 20,  -- pedidos de reserva por IP...
  attempts_window_min integer not null default 10   -- ...nesta janela de minutos
);
insert into public.registration_limits default values on conflict do nothing;

create table if not exists public.reserve_attempts (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  ip         text not null
);
create index if not exists reserve_attempts_ip_idx on public.reserve_attempts (ip, created_at);

alter table public.ticket_types          enable row level security;
alter table public.registrations         enable row level security;
alter table public.registration_athletes enable row level security;
alter table public.registration_limits   enable row level security;
alter table public.reserve_attempts      enable row level security;
revoke all on public.ticket_types, public.registrations, public.registration_athletes,
              public.registration_limits, public.reserve_attempts from anon, authenticated;

-- ---------- Disponibilidade (pública) ----------
create or replace function public.ticket_availability()
returns table (code text, team_size integer, price_cents integer, on_sale boolean, remaining integer)
language sql stable security definer set search_path = public as $$
  select t.code, t.team_size, t.price_cents, t.on_sale,
         greatest(0, t.capacity - (
           select count(*) from public.registrations r
           where r.ticket_type = t.code
             and (r.status = 'paid' or (r.status = 'hold' and r.expires_at > now()))
         ))::integer
  from public.ticket_types t
  order by t.sort;
$$;

-- ---------- Reserva: bloqueia um lugar durante hold_minutes ----------
-- O "for update" na linha do tipo de bilhete põe as reservas desse tipo em fila,
-- por isso duas pessoas nunca ficam com o último lugar.
-- Antes disso, trava quem faz pedidos a mais a partir do mesmo IP.
create or replace function public.reserve_ticket(p_type text, p_men integer, p_women integer, p_lang text default null, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t     public.ticket_types;
  r     public.registrations;
  lim   public.registration_limits;
  v_ip  text := nullif(left(btrim(coalesce(p_ip, '')), 64), '');
  taken integer;
begin
  select * into lim from public.registration_limits;
  if v_ip is not null then
    if (select count(*) from public.reserve_attempts a
        where a.ip = v_ip
          and a.created_at > clock_timestamp() - make_interval(mins => lim.attempts_window_min)) >= lim.max_attempts_per_ip then
      return jsonb_build_object('ok', false, 'error', 'rate_limited');
    end if;
    insert into public.reserve_attempts (ip) values (v_ip);
    if random() < 0.02 then
      delete from public.reserve_attempts where created_at < now() - interval '1 day';
    end if;
  end if;

  select * into t from public.ticket_types where code = p_type for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'unknown_type'); end if;
  if not t.on_sale then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if p_men is null or p_women is null or p_men < 0 or p_women < 0 or p_men + p_women <> t.team_size then
    return jsonb_build_object('ok', false, 'error', 'invalid_team');
  end if;

  select count(*) into taken from public.registrations
  where ticket_type = p_type
    and (status = 'paid' or (status = 'hold' and expires_at > clock_timestamp()));
  if taken >= t.capacity then return jsonb_build_object('ok', false, 'error', 'sold_out'); end if;

  if v_ip is not null and (select count(*) from public.registrations x
                           where x.ip = v_ip and x.status = 'hold' and x.expires_at > clock_timestamp()) >= lim.max_holds_per_ip then
    return jsonb_build_object('ok', false, 'error', 'too_many_holds');
  end if;

  insert into public.registrations (ticket_type, men, women, price_cents, expires_at, lang, ip)
  values (p_type, p_men, p_women, t.price_cents,
          clock_timestamp() + make_interval(mins => t.hold_minutes),
          case when p_lang in ('en','pt') then p_lang end, v_ip)
  returning * into r;

  return jsonb_build_object('ok', true, 'token', r.token, 'expires_at', r.expires_at,
                            'price_cents', r.price_cents, 'team_size', t.team_size);
end $$;

-- ---------- Estado de uma reserva (para retomar depois de recarregar a página) ----------
create or replace function public.get_registration(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'ticket_type', r.ticket_type, 'men', r.men, 'women', r.women,
                              'price_cents', r.price_cents, 'expires_at', r.expires_at,
                              'status', case when r.status = 'hold' and r.expires_at <= now() then 'expired' else r.status end)
    from public.registrations r where r.token = p_token
  ), jsonb_build_object('ok', false, 'error', 'not_found'));
$$;

-- ---------- Libertar a reserva (a pessoa voltou atrás) ----------
create or replace function public.release_ticket(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update public.registrations set status = 'cancelled' where token = p_token and status = 'hold';
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Dados do comprador + atletas ----------
create or replace function public.save_registration_details(p_token uuid, p_buyer jsonb, p_athletes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r      public.registrations;
  t      public.ticket_types;
  a      jsonb;
  em     text;
  emails text[] := '{}';
  n_m    integer := 0;
  n_w    integer := 0;
  re     constant text := '^[^@\s]+@[^@\s]+\.[^@\s]+$';
begin
  select * into r from public.registrations where token = p_token for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if r.status <> 'hold' or r.expires_at <= clock_timestamp() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;
  select * into t from public.ticket_types where code = r.ticket_type;

  em := lower(btrim(coalesce(p_buyer->>'email', '')));
  if char_length(btrim(coalesce(p_buyer->>'first_name', ''))) not between 1 and 60
     or char_length(btrim(coalesce(p_buyer->>'last_name', ''))) not between 1 and 60
     or char_length(em) > 254 or em !~* re
     or btrim(coalesce(p_buyer->>'phone', '')) !~ '^\+?[0-9 ()-]{7,20}$'
     or char_length(btrim(coalesce(p_buyer->>'street', ''))) not between 3 and 120
     or char_length(btrim(coalesce(p_buyer->>'postal_code', ''))) not between 2 and 16
     or char_length(btrim(coalesce(p_buyer->>'city', ''))) not between 1 and 80
     or coalesce(p_buyer->>'country', '') !~ '^[A-Z]{2}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_buyer');
  end if;
  if p_buyer->'privacy' is distinct from 'true'::jsonb
     or p_buyer->'terms' is distinct from 'true'::jsonb
     or p_buyer->'liability' is distinct from 'true'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'consent_required');
  end if;

  if p_athletes is null or jsonb_typeof(p_athletes) <> 'array' or jsonb_array_length(p_athletes) <> t.team_size then
    return jsonb_build_object('ok', false, 'error', 'invalid_athletes');
  end if;
  for a in select value from jsonb_array_elements(p_athletes) loop
    em := lower(btrim(coalesce(a->>'email', '')));
    if char_length(btrim(coalesce(a->>'first_name', ''))) not between 1 and 60
       or char_length(btrim(coalesce(a->>'last_name', ''))) not between 1 and 60
       or char_length(em) > 254 or em !~* re
       or coalesce(a->>'gender', '') not in ('male','female')
       or a->'terms' is distinct from 'true'::jsonb
       or char_length(coalesce(a->>'signature', '')) not between 200 and 400000
       or a->>'signature' !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_athletes');
    end if;
    if em = any(emails) then return jsonb_build_object('ok', false, 'error', 'duplicate_email'); end if;
    emails := emails || em;
    if a->>'gender' = 'male' then n_m := n_m + 1; else n_w := n_w + 1; end if;
  end loop;
  if n_m <> r.men or n_w <> r.women then
    return jsonb_build_object('ok', false, 'error', 'gender_mismatch');
  end if;

  update public.registrations set
    buyer_first_name = btrim(p_buyer->>'first_name'),
    buyer_last_name  = btrim(p_buyer->>'last_name'),
    buyer_email      = lower(btrim(p_buyer->>'email')),
    buyer_phone      = btrim(p_buyer->>'phone'),
    buyer_street     = btrim(p_buyer->>'street'),
    buyer_postal_code = btrim(p_buyer->>'postal_code'),
    buyer_city       = btrim(p_buyer->>'city'),
    buyer_country    = p_buyer->>'country',
    accepted_privacy = true, accepted_terms = true, accepted_liability = true,
    details_at       = now()
  where id = r.id;

  delete from public.registration_athletes where registration_id = r.id;
  insert into public.registration_athletes (registration_id, position, first_name, last_name, email, gender,
                                            accepted_ticket_terms, signature, waiver_version, signed_at)
  select r.id, e.ord, btrim(e.x->>'first_name'), btrim(e.x->>'last_name'), lower(btrim(e.x->>'email')), e.x->>'gender',
         true, e.x->>'signature', left(e.x->>'waiver_version', 40), now()
  from jsonb_array_elements(p_athletes) with ordinality as e(x, ord);

  return jsonb_build_object('ok', true, 'expires_at', r.expires_at, 'price_cents', r.price_cents);
end $$;

revoke all on function public.ticket_availability() from public;
revoke all on function public.reserve_ticket(text, integer, integer, text, text) from public, anon, authenticated;
revoke all on function public.get_registration(uuid) from public;
revoke all on function public.release_ticket(uuid) from public;
revoke all on function public.save_registration_details(uuid, jsonb, jsonb) from public;
grant execute on function public.ticket_availability() to anon, authenticated;
grant execute on function public.reserve_ticket(text, integer, integer, text, text) to service_role;
grant execute on function public.get_registration(uuid) to anon, authenticated;
grant execute on function public.release_ticket(uuid) to anon, authenticated;
grant execute on function public.save_registration_details(uuid, jsonb, jsonb) to anon, authenticated;
