-- ============================================================
-- Pagamentos das inscrições (Stripe Checkout embutido).
-- Só as Edge Functions create-checkout e checkout-webhook (service role) chamam estas funções.
-- O lugar só passa a "paid" aqui, numa operação única por tipo de bilhete: se o pagamento
-- chegar depois de a reserva expirar e já não houver vaga, devolve 'no_place' e o webhook reembolsa.
-- ============================================================

alter table public.registrations
  add column if not exists stripe_session_id     text,
  add column if not exists stripe_payment_intent text,
  add column if not exists paid_at               timestamptz,
  add column if not exists amount_paid_cents     integer,
  add column if not exists payment_method        text,
  add column if not exists receipt_url           text,
  add column if not exists refunded_at           timestamptz,
  add column if not exists confirmation_sent_at  timestamptz,
  add column if not exists livemode              boolean;   -- false = pagamento de teste (sandbox)

alter table public.registrations drop constraint if exists registrations_status_check;
alter table public.registrations add constraint registrations_status_check
  check (status in ('hold','paid','cancelled','refunded'));

create unique index if not exists registrations_payment_intent_idx
  on public.registrations (stripe_payment_intent) where stripe_payment_intent is not null;

-- ---------- Antes de criar a sessão de pagamento ----------
create or replace function public.checkout_begin(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.registrations;
begin
  select * into r from public.registrations where token = p_token;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if r.status = 'paid' then return jsonb_build_object('ok', false, 'error', 'already_paid'); end if;
  if r.status <> 'hold' or r.expires_at <= clock_timestamp() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;
  if r.details_at is null then return jsonb_build_object('ok', false, 'error', 'details_missing'); end if;
  return jsonb_build_object('ok', true, 'id', r.id, 'ticket_type', r.ticket_type, 'price_cents', r.price_cents,
                            'email', r.buyer_email, 'lang', r.lang, 'stripe_session_id', r.stripe_session_id);
end $$;

-- ---------- Pagamento confirmado pela Stripe ----------
-- result: 'paid' (inscrição confirmada) | 'already' (mesmo pagamento, repetido) |
--         'duplicate' (segundo pagamento da mesma inscrição) | 'no_place' (já não há vaga)
create or replace function public.confirm_payment(p_registration uuid, p_session text, p_payment_intent text,
                                                  p_amount integer, p_method text, p_receipt text, p_livemode boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r     public.registrations;
  t     public.ticket_types;
  taken integer;
begin
  select * into r from public.registrations where id = p_registration;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  -- mesma ordem de bloqueio que reserve_ticket: primeiro o tipo de bilhete
  select * into t from public.ticket_types where code = r.ticket_type for update;
  select * into r from public.registrations where id = p_registration for update;

  if r.status = 'paid' then
    return jsonb_build_object('ok', true, 'result',
      case when r.stripe_payment_intent is not distinct from p_payment_intent then 'already' else 'duplicate' end);
  end if;
  if r.status = 'refunded' then return jsonb_build_object('ok', true, 'result', 'no_place'); end if;

  -- reserva já expirada (ou cancelada): só entra se ainda houver vaga
  if not (r.status = 'hold' and r.expires_at > clock_timestamp()) then
    select count(*) into taken from public.registrations x
    where x.ticket_type = r.ticket_type and x.id <> r.id
      and (x.status = 'paid' or (x.status = 'hold' and x.expires_at > clock_timestamp()));
    if taken >= t.capacity then return jsonb_build_object('ok', true, 'result', 'no_place'); end if;
  end if;

  update public.registrations set
    status = 'paid', paid_at = now(), stripe_session_id = p_session, stripe_payment_intent = p_payment_intent,
    amount_paid_cents = p_amount, payment_method = p_method, receipt_url = p_receipt, livemode = p_livemode
  where id = r.id;
  return jsonb_build_object('ok', true, 'result', 'paid');
end $$;

revoke all on function public.checkout_begin(uuid) from public, anon, authenticated;
revoke all on function public.confirm_payment(uuid, text, text, integer, text, text, boolean) from public, anon, authenticated;
grant execute on function public.checkout_begin(uuid) to service_role;
grant execute on function public.confirm_payment(uuid, text, text, integer, text, text, boolean) to service_role;

-- ---------- Dashboard: inclui os dados do pagamento ----------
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
          'paid_at', r.paid_at, 'payment_method', r.payment_method, 'receipt_url', r.receipt_url,
          'refunded_at', r.refunded_at, 'livemode', r.livemode,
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
