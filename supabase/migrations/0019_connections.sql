-- Feature 10: connecting flights.
-- Run once in the Supabase dashboard: SQL Editor → New query → paste → Run.

-- A row exists only while a passenger has chosen to tell crew about their
-- connection. Looking one up without sharing never reaches the database.
create table if not exists public.connections (
  flight_id text not null,
  seat text not null check (seat ~ '^([1-9]|[1-5][0-9]|60)[A-HJK]$'),
  number text not null check (char_length(number) between 3 and 8),
  destination text not null check (char_length(destination) between 1 and 4),
  departs_utc timestamptz not null,
  gate text check (gate is null or char_length(gate) <= 8),
  terminal text check (terminal is null or char_length(terminal) <= 8),
  status text not null default 'Unknown' check (char_length(status) <= 24),
  shared_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (flight_id, seat)
);

-- Stricter than earlier tables: only signed-in crew can read connections.
alter table public.connections enable row level security;
drop policy if exists "crew read connections" on public.connections;
create policy "crew read connections" on public.connections
  for select to authenticated using (is_crew());
grant select on public.connections to authenticated;

-- Passenger: share or update their connection (also used to refresh a delay or gate change).
create or replace function public.connection_share(
  p_flight text, p_seat text, p_number text, p_destination text,
  p_departs timestamptz, p_gate text, p_terminal text, p_status text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_departs is null then raise exception 'Connection is missing a departure time.'; end if;
  insert into connections (flight_id, seat, number, destination, departs_utc, gate, terminal, status)
  values (p_flight, upper(p_seat), upper(p_number), upper(p_destination), p_departs,
          nullif(btrim(p_gate), ''), nullif(btrim(p_terminal), ''), coalesce(p_status, 'Unknown'))
  on conflict (flight_id, seat) do update set
    number = excluded.number, destination = excluded.destination, departs_utc = excluded.departs_utc,
    gate = excluded.gate, terminal = excluded.terminal, status = excluded.status, updated_at = now();
end $$;

-- Passenger: stop sharing. Deletes the row.
create or replace function public.connection_unshare(p_flight text, p_seat text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from connections where flight_id = p_flight and seat = upper(p_seat);
end $$;

-- Passenger: their own row only (they can't read the table).
create or replace function public.connection_mine(p_flight text, p_seat text)
returns setof connections language sql stable security definer set search_path = public as $$
  select * from connections where flight_id = p_flight and seat = upper(p_seat)
$$;

revoke all on function public.connection_share(text, text, text, text, timestamptz, text, text, text) from public;
revoke all on function public.connection_unshare(text, text) from public;
revoke all on function public.connection_mine(text, text) from public;
grant execute on function public.connection_share(text, text, text, text, timestamptz, text, text, text) to anon, authenticated;
grant execute on function public.connection_unshare(text, text) to anon, authenticated;
grant execute on function public.connection_mine(text, text) to anon, authenticated;

do $$
begin
  alter publication supabase_realtime add table public.connections;
exception when duplicate_object then null;
end $$;
