-- Contacto de emergência de cada atleta (nome e telemóvel): obrigatório na inscrição, visível no admin.
alter table public.registration_athletes
  add column if not exists emergency_name  text,
  add column if not exists emergency_phone text;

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
       or char_length(btrim(coalesce(a->>'emergency_name', ''))) not between 2 and 120
       or btrim(coalesce(a->>'emergency_phone', '')) !~ '^\+?[0-9 ()-]{7,20}$'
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
                                            accepted_ticket_terms, signature, waiver_version, signed_at,
                                            emergency_name, emergency_phone)
  select r.id, e.ord, btrim(e.x->>'first_name'), btrim(e.x->>'last_name'), lower(btrim(e.x->>'email')), e.x->>'gender',
         true, e.x->>'signature', left(e.x->>'waiver_version', 40), now(),
         btrim(e.x->>'emergency_name'), btrim(e.x->>'emergency_phone')
  from jsonb_array_elements(p_athletes) with ordinality as e(x, ord);

  return jsonb_build_object('ok', true, 'expires_at', r.expires_at, 'price_cents', r.price_cents);
end $$;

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
          'paid_at', r.paid_at, 'payment_method', r.payment_method, 'receipt_url', r.receipt_url,
          'refunded_at', r.refunded_at, 'livemode', r.livemode,
          'athletes', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', a.id, 'position', a.position, 'first_name', a.first_name, 'last_name', a.last_name,
              'email', a.email, 'gender', a.gender,
              'emergency_name', a.emergency_name, 'emergency_phone', a.emergency_phone, 'signed', a.signature is not null, 'signed_at', a.signed_at
            ) order by a.position)
            from public.registration_athletes a where a.registration_id = r.id), '[]'::jsonb)
        ) as j
        from public.registrations r
        order by r.created_at desc
        limit 3000
      ) x), '[]'::jsonb)
  );
end $$;
