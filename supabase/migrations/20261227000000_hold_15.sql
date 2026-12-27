-- A reserva passa a durar 20 minutos (o tempo que aparece no temporizador da página de registo).
alter table public.ticket_types alter column hold_minutes set default 20;
update public.ticket_types set hold_minutes = 20;
