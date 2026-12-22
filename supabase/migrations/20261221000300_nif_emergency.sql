alter table public.registrations add column if not exists buyer_nif text;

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
  if coalesce(p_buyer->>'nif','') !~ '^[A-Za-z0-9 ]{0,20}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_buyer');
  end if;
  if t.team_size > 1 and not public.team_name_ok(p_buyer->>'team_name') then
    return jsonb_build_object('ok', false, 'error', 'invalid_team_name');
  end if;
  if p_buyer->'privacy' is distinct from 'true'::jsonb
     or p_buyer->'terms' is distinct from 'true'::jsonb
     or (t.team_size > 1 and p_buyer->'mates_consent' is distinct from 'true'::jsonb) then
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
         or a->'waiver_accepted' is distinct from 'true'::jsonb then
        return jsonb_build_object('ok', false, 'error', 'invalid_athletes');
      end if;
      if regexp_replace(a->>'emergency_phone', '\D', '', 'g') = regexp_replace(p_buyer->>'phone', '\D', '', 'g')
         or lower(btrim(a->>'emergency_name')) = lower(btrim(coalesce(a->>'first_name','') || ' ' || coalesce(a->>'last_name',''))) then
        return jsonb_build_object('ok', false, 'error', 'emergency_same');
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
    buyer_nif        = nullif(regexp_replace(coalesce(p_buyer->>'nif',''), '\s', '', 'g'), ''),
    team_name        = case when t.team_size > 1 then btrim(p_buyer->>'team_name') end,
    accepted_privacy = true, accepted_terms = true, accepted_liability = false,
    accepted_mates_consent = t.team_size > 1,
    details_at       = now()
  where id = r.id;

  delete from public.registration_athletes where registration_id = r.id;
  insert into public.registration_athletes (registration_id, position, email, first_name, last_name, gender,
                                            accepted_ticket_terms, waiver_version, signed_at,
                                            emergency_name, emergency_phone, invite_token)
  select r.id, e.ord, lower(btrim(e.x->>'email')),
         case when e.ord = 1 then btrim(e.x->>'first_name') end,
         case when e.ord = 1 then btrim(e.x->>'last_name') end,
         case when e.ord = 1 then e.x->>'gender' end,
         e.ord = 1,
         case when e.ord = 1 then left(e.x->>'waiver_version', 40) end,
         case when e.ord = 1 then now() end,
         case when e.ord = 1 then btrim(e.x->>'emergency_name') end,
         case when e.ord = 1 then btrim(e.x->>'emergency_phone') end,
         case when e.ord > 1 then gen_random_uuid() end
  from jsonb_array_elements(p_athletes) with ordinality as e(x, ord);

  return jsonb_build_object('ok', true, 'expires_at', r.expires_at, 'price_cents', r.price_cents);
end $$;
