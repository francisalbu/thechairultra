-- A reserva dura 30 minutos, o mesmo tempo que a sessão de pagamento da Stripe.
alter table public.ticket_types alter column hold_minutes set default 30;
update public.ticket_types set hold_minutes = 30;
