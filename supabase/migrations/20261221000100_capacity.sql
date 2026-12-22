-- Stock definitivo: solo 250, duos 150, crews 70.
-- A reserva (reserve_ticket) e a confirmação do pagamento (confirm_payment) já contam "pagos + reservas ativas"
-- com a linha do tipo de bilhete bloqueada, por isso o lugar de quem está a reservar sai logo do stock.
-- Aqui acrescenta-se uma trava final na própria base de dados: é impossível haver mais inscrições pagas do que capacity.

update public.ticket_types set capacity = 250 where code = 'solo';
update public.ticket_types set capacity = 150 where code = 'duo';
update public.ticket_types set capacity = 70  where code = 'crew4';

create or replace function public.enforce_capacity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  cap   integer;
  taken integer;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') then return new; end if;
  select capacity into cap from public.ticket_types where code = new.ticket_type for update;
  select count(*) into taken from public.registrations
   where ticket_type = new.ticket_type and status = 'paid' and id <> new.id;
  if taken >= cap then
    raise exception 'capacity_exceeded: % (%/%)', new.ticket_type, taken, cap using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists registrations_capacity on public.registrations;
create trigger registrations_capacity
  before insert or update of status on public.registrations
  for each row execute function public.enforce_capacity();
