-- Equipas (duo e crew): cada atleta preenche os seus dados e assina por si.
-- O capitão preenche e assina só por si e indica o email dos colegas; depois do pagamento, cada colega
-- recebe um link pessoal (invite_token) para completar os dados, o contacto de emergência e a assinatura.
alter table public.registration_athletes
  alter column first_name drop not null,
  alter column last_name drop not null,
  alter column gender drop not null,
  add column if not exists invite_token uuid unique,
  add column if not exists invited_at   timestamptz;

create or replace function public.save_registration_details(p_token uuid, p_buyer jsonb, p_athletes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r      public.registrations;
  t      public.ticket_types;
  a      jsonb;
  i      integer := 0;
  em     text;
  emails text[] := '{}';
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
    i := i + 1;
    em := lower(btrim(coalesce(a->>'email', '')));
    if char_length(em) > 254 or em !~* re then
      return jsonb_build_object('ok', false, 'error', 'invalid_athletes');
    end if;
    -- só o 1.º atleta (quem está a inscrever) preenche os dados e assina aqui
    if i = 1 then
      if char_length(btrim(coalesce(a->>'first_name', ''))) not between 1 and 60
         or char_length(btrim(coalesce(a->>'last_name', ''))) not between 1 and 60
         or coalesce(a->>'gender', '') not in ('male','female')
         or char_length(btrim(coalesce(a->>'emergency_name', ''))) not between 2 and 120
         or btrim(coalesce(a->>'emergency_phone', '')) !~ '^\+?[0-9 ()-]{7,20}$'
         or a->'terms' is distinct from 'true'::jsonb
         or char_length(coalesce(a->>'signature', '')) not between 200 and 400000
         or a->>'signature' !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' then
        return jsonb_build_object('ok', false, 'error', 'invalid_athletes');
      end if;
      if (a->>'gender' = 'male' and r.men < 1) or (a->>'gender' = 'female' and r.women < 1) then
        return jsonb_build_object('ok', false, 'error', 'gender_mismatch');
      end if;
    end if;
    if em = any(emails) then return jsonb_build_object('ok', false, 'error', 'duplicate_email'); end if;
    emails := emails || em;
  end loop;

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
  insert into public.registration_athletes (registration_id, position, email, first_name, last_name, gender,
                                            accepted_ticket_terms, signature, waiver_version, signed_at,
                                            emergency_name, emergency_phone, invite_token)
  select r.id, e.ord, lower(btrim(e.x->>'email')),
         case when e.ord = 1 then btrim(e.x->>'first_name') end,
         case when e.ord = 1 then btrim(e.x->>'last_name') end,
         case when e.ord = 1 then e.x->>'gender' end,
         e.ord = 1,
         case when e.ord = 1 then e.x->>'signature' end,
         case when e.ord = 1 then left(e.x->>'waiver_version', 40) end,
         case when e.ord = 1 then now() end,
         case when e.ord = 1 then btrim(e.x->>'emergency_name') end,
         case when e.ord = 1 then btrim(e.x->>'emergency_phone') end,
         case when e.ord > 1 then gen_random_uuid() end
  from jsonb_array_elements(p_athletes) with ordinality as e(x, ord);

  return jsonb_build_object('ok', true, 'expires_at', r.expires_at, 'price_cents', r.price_cents);
end $$;

-- ---------- Convite: o que o colega vê ao abrir o link ----------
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
  select * into t from public.ticket_types where code = r.ticket_type;
  select * into c from public.registration_athletes where registration_id = r.id and position = 1;
  if (select count(*) from public.registration_athletes x where x.registration_id = r.id and x.id <> a.id and x.gender = 'male') < r.men then g := g || 'male'::text; end if;
  if (select count(*) from public.registration_athletes x where x.registration_id = r.id and x.id <> a.id and x.gender = 'female') < r.women then g := g || 'female'::text; end if;
  return jsonb_build_object('ok', true, 'done', a.signature is not null, 'ticket_type', r.ticket_type, 'team_size', t.team_size,
    'men', r.men, 'women', r.women, 'lang', r.lang, 'email', a.email, 'position', a.position, 'genders', to_jsonb(g),
    'captain', btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')));
end $$;

-- ---------- Convite: o colega preenche os seus dados e assina ----------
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
  if a.signature is not null then return jsonb_build_object('ok', false, 'error', 'already_done'); end if;

  if char_length(btrim(coalesce(p_athlete->>'first_name', ''))) not between 1 and 60
     or char_length(btrim(coalesce(p_athlete->>'last_name', ''))) not between 1 and 60
     or coalesce(p_athlete->>'gender', '') not in ('male','female')
     or char_length(btrim(coalesce(p_athlete->>'emergency_name', ''))) not between 2 and 120
     or btrim(coalesce(p_athlete->>'emergency_phone', '')) !~ '^\+?[0-9 ()-]{7,20}$'
     or p_athlete->'terms' is distinct from 'true'::jsonb
     or char_length(coalesce(p_athlete->>'signature', '')) not between 200 and 400000
     or p_athlete->>'signature' !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' then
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
    accepted_ticket_terms = true, signature = p_athlete->>'signature',
    waiver_version = left(p_athlete->>'waiver_version', 40), signed_at = now()
  where id = a.id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.get_invite(uuid) from public;
revoke all on function public.complete_invite(uuid, jsonb) from public;
grant execute on function public.get_invite(uuid) to anon, authenticated;
grant execute on function public.complete_invite(uuid, jsonb) to anon, authenticated;

-- ---------- Admin: mostra os convites por completar ----------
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
              'emergency_name', a.emergency_name, 'emergency_phone', a.emergency_phone, 'signed', a.signature is not null,
              'invite_token', case when a.signature is null then a.invite_token end, 'invited_at', a.invited_at, 'signed_at', a.signed_at
            ) order by a.position)
            from public.registration_athletes a where a.registration_id = r.id), '[]'::jsonb)
        ) as j
        from public.registrations r
        order by r.created_at desc
        limit 3000
      ) x), '[]'::jsonb)
  );
end $$;
