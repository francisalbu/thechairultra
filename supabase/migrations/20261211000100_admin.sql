-- ============================================================
-- Dashboard privado (admin.html): quem tem acesso e o que pode ver/mudar.
-- O acesso é por conta do Supabase Auth; só entram as contas listadas em public.admins.
-- Dar acesso (depois de criar o utilizador em Authentication → Users):
--   insert into public.admins (user_id) select id from auth.users where email = 'nome@exemplo.com';
-- ============================================================

create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

-- ---------- Tudo o que o dashboard mostra ----------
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
          'price_cents', r.price_cents, 'expires_at', r.expires_at, 'lang', r.lang,
          'status', case when r.status = 'hold' and r.expires_at <= now() then 'expired' else r.status end,
          'first_name', r.buyer_first_name, 'last_name', r.buyer_last_name, 'email', r.buyer_email, 'phone', r.buyer_phone,
          'street', r.buyer_street, 'postal_code', r.buyer_postal_code, 'city', r.buyer_city, 'country', r.buyer_country,
          'athletes', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', a.id, 'position', a.position, 'first_name', a.first_name, 'last_name', a.last_name,
              'email', a.email, 'gender', a.gender, 'signed', a.signature is not null, 'signed_at', a.signed_at
            ) order by a.position)
            from public.registration_athletes a where a.registration_id = r.id), '[]'::jsonb)
        ) as j
        from public.registrations r
        order by r.created_at desc
        limit 3000
      ) x), '[]'::jsonb)
  );
end $$;

-- ---------- Assinatura de um atleta ----------
create or replace function public.admin_signature(p_athlete uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  return coalesce((
    select jsonb_build_object('ok', true, 'signature', a.signature, 'waiver_version', a.waiver_version, 'signed_at', a.signed_at)
    from public.registration_athletes a where a.id = p_athlete
  ), jsonb_build_object('ok', false, 'error', 'not_found'));
end $$;

-- ---------- Mudar preço, vagas, tempo de bloqueio e abrir/fechar vendas ----------
create or replace function public.admin_update_ticket_type(p_code text, p_price_cents integer, p_capacity integer, p_on_sale boolean, p_hold_minutes integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if p_price_cents is null or p_price_cents < 0 or p_price_cents > 10000000
     or p_capacity is null or p_capacity < 0 or p_capacity > 100000
     or p_hold_minutes is null or p_hold_minutes < 1 or p_hold_minutes > 120
     or p_on_sale is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  update public.ticket_types
     set price_cents = p_price_cents, capacity = p_capacity, on_sale = p_on_sale, hold_minutes = p_hold_minutes
   where code = p_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.admin_dashboard() from public, anon;
revoke all on function public.admin_signature(uuid) from public, anon;
revoke all on function public.admin_update_ticket_type(text, integer, integer, boolean, integer) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_dashboard() to authenticated;
grant execute on function public.admin_signature(uuid) to authenticated;
grant execute on function public.admin_update_ticket_type(text, integer, integer, boolean, integer) to authenticated;
