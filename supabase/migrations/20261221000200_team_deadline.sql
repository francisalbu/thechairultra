-- Equipas (duos/crews): depois de o capitão pagar, a equipa tem 72 horas para ficar completa.
-- Lembretes a cada 24 h; se passar o prazo, o pagamento é reembolsado e o lugar é libertado
-- (feito pela Edge Function team-deadline, agendada de 15 em 15 minutos).

alter table public.registrations
  add column if not exists team_deadline        timestamptz,
  add column if not exists team_reminders_sent  integer not null default 0,
  add column if not exists team_expired_at      timestamptz;

-- ao passar a "paid", uma equipa fica com 72 h para completar
create or replace function public.set_team_deadline()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and old.status <> 'paid' and new.team_deadline is null
     and (select team_size from public.ticket_types where code = new.ticket_type) > 1 then
    new.team_deadline := now() + interval '72 hours';
  end if;
  return new;
end $$;

drop trigger if exists registrations_team_deadline on public.registrations;
create trigger registrations_team_deadline
  before update of status on public.registrations
  for each row execute function public.set_team_deadline();

-- Convites: depois do prazo deixam de funcionar
create or replace function public.get_invite(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.registration_athletes;
  c public.registration_athletes;
  r public.registrations;
  t public.ticket_types;
  g text[] := '{}';
begin
  select * into a from public.registration_athletes where invite_token = p_token;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into r from public.registrations where id = a.registration_id;
  if r.status <> 'paid' then return jsonb_build_object('ok', false, 'error', 'unavailable'); end if;
  if a.signed_at is null and r.team_deadline is not null and r.team_deadline <= now() then
    return jsonb_build_object('ok', false, 'error', 'deadline');
  end if;
  select * into t from public.ticket_types where code = r.ticket_type;
  select * into c from public.registration_athletes where registration_id = r.id and position = 1;
  if (select count(*) from public.registration_athletes x where x.registration_id = r.id and x.id <> a.id and x.gender = 'male') < r.men then g := g || 'male'::text; end if;
  if (select count(*) from public.registration_athletes x where x.registration_id = r.id and x.id <> a.id and x.gender = 'female') < r.women then g := g || 'female'::text; end if;
  return jsonb_build_object('ok', true, 'done', a.signed_at is not null, 'ticket_type', r.ticket_type, 'team_size', t.team_size,
    'men', r.men, 'women', r.women, 'lang', r.lang, 'email', a.email, 'position', a.position, 'genders', to_jsonb(g),
    'deadline', r.team_deadline,
    'captain', btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')));
end $$;

create or replace function public.complete_invite(p_token uuid, p_athlete jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.registration_athletes;
  r public.registrations;
  n integer;
begin
  select * into a from public.registration_athletes where invite_token = p_token;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into r from public.registrations where id = a.registration_id for update;
  if r.status <> 'paid' then return jsonb_build_object('ok', false, 'error', 'unavailable'); end if;
  select * into a from public.registration_athletes where id = a.id;
  if a.signed_at is not null then return jsonb_build_object('ok', false, 'error', 'already_done'); end if;
  if r.team_deadline is not null and r.team_deadline <= now() then
    return jsonb_build_object('ok', false, 'error', 'deadline');
  end if;

  if char_length(btrim(coalesce(p_athlete->>'first_name', ''))) not between 1 and 60
     or char_length(btrim(coalesce(p_athlete->>'last_name', ''))) not between 1 and 60
     or coalesce(p_athlete->>'gender', '') not in ('male','female')
     or char_length(btrim(coalesce(p_athlete->>'emergency_name', ''))) not between 2 and 120
     or btrim(coalesce(p_athlete->>'emergency_phone', '')) !~ '^\+?[0-9 ()-]{7,20}$'
     or p_athlete->'terms' is distinct from 'true'::jsonb
     or p_athlete->'waiver_accepted' is distinct from 'true'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select count(*) into n from public.registration_athletes x
   where x.registration_id = r.id and x.id <> a.id and x.gender = p_athlete->>'gender';
  if (p_athlete->>'gender' = 'male' and n >= r.men) or (p_athlete->>'gender' = 'female' and n >= r.women) then
    return jsonb_build_object('ok', false, 'error', 'gender_full');
  end if;

  update public.registration_athletes set
    first_name = btrim(p_athlete->>'first_name'), last_name = btrim(p_athlete->>'last_name'),
    gender = p_athlete->>'gender',
    emergency_name = btrim(p_athlete->>'emergency_name'), emergency_phone = btrim(p_athlete->>'emergency_phone'),
    accepted_ticket_terms = true,
    waiver_version = left(p_athlete->>'waiver_version', 40), signed_at = now()
  where id = a.id;
  return jsonb_build_object('ok', true);
end $$;

-- Admin: prolongar o prazo de uma equipa
create or replace function public.admin_extend_deadline(p_id uuid, p_hours integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_hours is null or p_hours not between 1 and 720 then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  update public.registrations
     set team_deadline = greatest(team_deadline, now()) + make_interval(hours => p_hours)
   where id = p_id and status = 'paid' and team_deadline is not null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.admin_extend_deadline(uuid, integer) from public, anon;
grant execute on function public.admin_extend_deadline(uuid, integer) to authenticated;

-- Dashboard: inclui nome da equipa e prazo
create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'user_id', auth.uid());
  end if;
  return jsonb_build_object(
    'ok', true,
    'types', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', t.code, 'team_size', t.team_size, 'price_cents', t.price_cents, 'capacity', t.capacity,
        'hold_minutes', t.hold_minutes, 'on_sale', t.on_sale,
        'paid',  (select count(*) from public.registrations r where r.ticket_type = t.code and r.status = 'paid'),
        'holds', (select count(*) from public.registrations r where r.ticket_type = t.code and r.status = 'hold' and r.expires_at > now())
      ) order by t.sort)
      from public.ticket_types t), '[]'::jsonb),
    'registrations', coalesce((
      select jsonb_agg(x.j order by x.created_at desc)
      from (
        select r.created_at, jsonb_build_object(
          'id', r.id, 'created_at', r.created_at, 'ticket_type', r.ticket_type, 'men', r.men, 'women', r.women,
          'price_cents', r.price_cents, 'amount_paid_cents', r.amount_paid_cents, 'expires_at', r.expires_at, 'lang', r.lang,
          'status', case when r.status = 'hold' and r.expires_at <= now() then 'expired' else r.status end,
          'first_name', r.buyer_first_name, 'last_name', r.buyer_last_name, 'email', r.buyer_email, 'phone', r.buyer_phone,
          'street', r.buyer_street, 'postal_code', r.buyer_postal_code, 'city', r.buyer_city, 'country', r.buyer_country,
          'team_name', r.team_name, 'team_deadline', r.team_deadline, 'team_reminders_sent', r.team_reminders_sent, 'team_expired_at', r.team_expired_at,
          'paid_at', r.paid_at, 'payment_method', r.payment_method, 'receipt_url', r.receipt_url,
          'refunded_at', r.refunded_at, 'livemode', r.livemode,
          'athletes', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', a.id, 'position', a.position, 'first_name', a.first_name, 'last_name', a.last_name,
              'email', a.email, 'gender', a.gender,
              'emergency_name', a.emergency_name, 'emergency_phone', a.emergency_phone, 'signed', a.signed_at is not null, 'has_signature', a.signature is not null, 'waiver_version', a.waiver_version,
              'invite_token', case when a.signed_at is null then a.invite_token end, 'invited_at', a.invited_at, 'signed_at', a.signed_at
            ) order by a.position)
            from public.registration_athletes a where a.registration_id = r.id), '[]'::jsonb)
        ) as j
        from public.registrations r
        order by r.created_at desc
        limit 3000
      ) x), '[]'::jsonb)
  );
end $$;

create extension if not exists pg_cron;
