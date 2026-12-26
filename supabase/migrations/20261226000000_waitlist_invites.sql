-- Convites da waitlist: um link pessoal (token) por email. Nenhum email é enviado por aqui.
-- Estados: unused (nunca usado) · in_progress (abriu uma reserva) · used (pagou).
create table if not exists public.waitlist_invites (
  token           uuid primary key default gen_random_uuid(),
  email           text not null unique,
  first_name      text,
  lang            text not null default 'en' check (lang in ('pt','en')),
  status          text not null default 'unused' check (status in ('unused','in_progress','used')),
  registration_id uuid,
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  used_at         timestamptz
);
alter table public.waitlist_invites enable row level security; -- sem policies: só a service role lê/escreve

alter table public.registrations add column if not exists invite_token uuid;

-- um convite por email (minúsculas), com o idioma e o nome do registo mais recente
insert into public.waitlist_invites (email, first_name, lang)
select distinct on (lower(btrim(email))) lower(btrim(email)), nullif(btrim(first_name), ''), case when lang = 'pt' then 'pt' else 'en' end
from public.waitlist24
where email is not null and btrim(email) <> ''
order by lower(btrim(email)), created_at desc
on conflict (email) do nothing;

-- quando a inscrição fica paga, o convite passa a "used"
create or replace function public.invite_mark_used() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and new.invite_token is not null then
    update public.waitlist_invites set status = 'used', used_at = now(), registration_id = new.id where token = new.invite_token;
  end if;
  return new;
end $$;
drop trigger if exists trg_invite_used on public.registrations;
create trigger trg_invite_used after insert or update of status on public.registrations
  for each row execute function public.invite_mark_used();
