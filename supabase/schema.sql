-- ShopBill cloud database (Supabase). Run once in Supabase: SQL Editor -> New query -> paste all -> Run.
-- Safe to run again (it replaces the functions and rules).
--
-- sync_rows : every row of every device table, as JSON (see src/syncCore.js)
-- members   : who belongs to the shop's account: owners (one or more, all with full rights), staff tied to one shop
-- invites   : e-mails the owner added (as owner or staff); the person joins on first sign-in
-- counters  : invoice / transfer number series (one series per shop), handed out one at a time

create table if not exists public.members (
  org_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text,
  role text not null check (role in ('owner', 'staff')),
  shop_uid text,                       -- staff: the shop they work in
  created_at timestamptz default now(),
  primary key (org_id, user_id)
);
create unique index if not exists members_one_org on public.members(user_id);

create table if not exists public.invites (
  org_id uuid not null,
  email text not null,
  shop_uid text not null,
  created_at timestamptz default now(),
  primary key (org_id, email)
);

-- mobile-number login (OTP): the member's mobile (digits with country code, e.g. 919876543210) and staff invited by mobile
alter table public.members add column if not exists phone text;
create table if not exists public.phone_invites (
  org_id uuid not null,
  phone text not null,                 -- digits only, with country code: 919876543210
  shop_uid text not null,
  created_at timestamptz default now(),
  primary key (org_id, phone)
);

-- a second owner (2026-12-11): an invite can be for an owner (all shops, full rights) or staff (one shop)
alter table public.invites add column if not exists role text not null default 'staff';
alter table public.phone_invites add column if not exists role text not null default 'staff';
alter table public.invites alter column shop_uid drop not null;
alter table public.phone_invites alter column shop_uid drop not null;
alter table public.invites drop constraint if exists invites_role_ok;
alter table public.invites add constraint invites_role_ok check (role in ('owner', 'staff'));
alter table public.phone_invites drop constraint if exists phone_invites_role_ok;
alter table public.phone_invites add constraint phone_invites_role_ok check (role in ('owner', 'staff'));

create table if not exists public.sync_rows (
  org_id uuid not null,
  tbl text not null,
  uid text not null,
  data jsonb not null default '{}',
  shop_uid text,
  updated_at timestamptz not null,     -- when the change was made on the device (newest wins)
  deleted boolean not null default false,
  server_at timestamptz not null default clock_timestamp(), -- when the cloud got it (devices pull by this)
  updated_by uuid,
  primary key (org_id, tbl, uid)
);
create index if not exists sync_rows_pull on public.sync_rows(org_id, server_at);

create table if not exists public.counters (
  org_id uuid not null,
  key text not null,
  value integer not null default 0,
  primary key (org_id, key)
);

-- ---- helpers (security definer: they read members without the row rules) ----
create or replace function public.my_org() returns uuid language sql stable security definer set search_path = public as
$$ select org_id from members where user_id = auth.uid() $$;
create or replace function public.my_role() returns text language sql stable security definer set search_path = public as
$$ select role from members where user_id = auth.uid() $$;
create or replace function public.my_shop() returns text language sql stable security definer set search_path = public as
$$ select shop_uid from members where user_id = auth.uid() $$;

-- tables staff never see or change. Since 2026-12-11 staff may type supplier invoices by hand for their own shop
-- (purchases, purchase_lines, suppliers are no longer owner-only; the app shows the saved list to owners only).
create or replace function public.owner_only(t text) returns boolean language sql immutable as
$$ select t in ('fees') $$;

-- first sign-in (e-mail or mobile OTP): join the account as owner or staff if invited, else become the owner of a new account.
-- Also keeps the member's e-mail / mobile up to date (a mobile linked later to an e-mail account). Returns the membership.
drop function if exists public.ensure_member();
create or replace function public.ensure_member() returns table(org_id uuid, role text, shop_uid text, phone text)
language plpgsql security definer set search_path = public as $$
declare e text := lower(coalesce(auth.jwt() ->> 'email', ''));
        p text := regexp_replace(coalesce(auth.jwt() ->> 'phone', ''), '\D', '', 'g');
        inv invites%rowtype;
        pinv phone_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not exists (select 1 from members m where m.user_id = auth.uid()) then
    if e <> '' then select * into inv from invites i where lower(i.email) = e limit 1; end if;
    if inv.org_id is not null then
      insert into members(org_id, user_id, email, phone, role, shop_uid)
      values (inv.org_id, auth.uid(), e, nullif(p, ''), inv.role, case when inv.role = 'owner' then null else inv.shop_uid end);
      delete from invites i where i.org_id = inv.org_id and lower(i.email) = e;
    else
      if p <> '' then select * into pinv from phone_invites i where i.phone = p limit 1; end if;
      if pinv.org_id is not null then
        insert into members(org_id, user_id, email, phone, role, shop_uid)
        values (pinv.org_id, auth.uid(), nullif(e, ''), p, pinv.role, case when pinv.role = 'owner' then null else pinv.shop_uid end);
        delete from phone_invites i where i.org_id = pinv.org_id and i.phone = p;
      else
        insert into members(org_id, user_id, email, phone, role) values (auth.uid(), auth.uid(), nullif(e, ''), nullif(p, ''), 'owner');
      end if;
    end if;
  else
    update members m set email = coalesce(nullif(e, ''), m.email), phone = coalesce(nullif(p, ''), m.phone)
     where m.user_id = auth.uid() and (m.phone is distinct from coalesce(nullif(p, ''), m.phone) or m.email is distinct from coalesce(nullif(e, ''), m.email));
  end if;
  return query select m.org_id, m.role, m.shop_uid, m.phone from members m where m.user_id = auth.uid();
end $$;

-- owner: invite a person by mobile number (they log in with OTP on that number); p_role 'staff' (one shop) or 'owner'
drop function if exists public.invite_staff_phone(text, text);
create or replace function public.invite_staff_phone(p_phone text, p_shop_uid text, p_role text default 'staff') returns void
language plpgsql security definer set search_path = public as $$
declare p text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
        r text := coalesce(p_role, 'staff');
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the owner can add people'; end if;
  if r not in ('owner', 'staff') then raise exception 'Choose Owner or Staff'; end if;
  if r = 'staff' and coalesce(p_shop_uid, '') = '' then raise exception 'Choose their shop'; end if;
  if length(p) = 10 then p := '91' || p; end if;
  if length(p) < 11 then raise exception 'Enter the 10-digit mobile number'; end if;
  insert into phone_invites(org_id, phone, shop_uid, role) values (my_org(), p, case when r = 'owner' then null else p_shop_uid end, r)
  on conflict (org_id, phone) do update set shop_uid = excluded.shop_uid, role = excluded.role;
end $$;

-- owner: invite a person (by the e-mail they will sign up with); p_role 'staff' (one shop) or 'owner' (all shops, full rights)
drop function if exists public.invite_staff(text, text);
create or replace function public.invite_staff(p_email text, p_shop_uid text, p_role text default 'staff') returns void
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(p_role, 'staff');
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the owner can add people'; end if;
  if r not in ('owner', 'staff') then raise exception 'Choose Owner or Staff'; end if;
  if r = 'staff' and coalesce(p_shop_uid, '') = '' then raise exception 'Choose their shop'; end if;
  insert into invites(org_id, email, shop_uid, role) values (my_org(), lower(trim(p_email)), case when r = 'owner' then null else p_shop_uid end, r)
  on conflict (org_id, email) do update set shop_uid = excluded.shop_uid, role = excluded.role;
end $$;

-- the next number of a series ('INV|<shop uid>|INV|26-27', 'ST|26-27'). p_min: the highest number this device already
-- has (bills made before cloud sync), so the cloud never hands out a number that is already used.
create or replace function public.next_number(p_key text, p_min integer default 0) returns integer
language plpgsql security definer set search_path = public as $$
declare o uuid := my_org(); v integer;
begin
  if o is null then raise exception 'Not a member of a shop account'; end if;
  insert into counters(org_id, key, value) values (o, p_key, greatest(coalesce(p_min, 0), 0) + 1)
  on conflict (org_id, key) do update set value = greatest(counters.value, coalesce(p_min, 0)) + 1
  returning value into v;
  return v;
end $$;

-- push: insert or update rows; an older change never replaces a newer one. Runs with the caller's rights (row rules apply).
create or replace function public.push_rows(rows jsonb) returns integer
language plpgsql security invoker set search_path = public as $$
declare o uuid := my_org(); n integer;
begin
  if o is null then raise exception 'Not a member of a shop account'; end if;
  insert into sync_rows(org_id, tbl, uid, data, shop_uid, updated_at, deleted, server_at, updated_by)
  select o, r->>'tbl', r->>'uid', coalesce(r->'data', '{}'::jsonb), r->>'shop_uid', (r->>'updated_at')::timestamptz,
         coalesce((r->>'deleted')::boolean, false), clock_timestamp(), auth.uid()
  from jsonb_array_elements(rows) as r
  on conflict (org_id, tbl, uid) do update
    set data = excluded.data, shop_uid = coalesce(excluded.shop_uid, sync_rows.shop_uid), updated_at = excluded.updated_at,
        deleted = excluded.deleted, server_at = clock_timestamp(), updated_by = auth.uid()
    where sync_rows.updated_at <= excluded.updated_at;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---- row rules ----
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.sync_rows enable row level security;
alter table public.counters enable row level security;
alter table public.phone_invites enable row level security;

drop policy if exists phone_invites_owner on public.phone_invites;
create policy phone_invites_owner on public.phone_invites for all using (org_id = my_org() and my_role() = 'owner')
  with check (org_id = my_org() and my_role() = 'owner');

drop policy if exists members_read on public.members;
create policy members_read on public.members for select using (org_id = my_org());

drop policy if exists invites_owner on public.invites;
create policy invites_owner on public.invites for all using (org_id = my_org() and my_role() = 'owner')
  with check (org_id = my_org() and my_role() = 'owner');

-- read: the owner everything; staff bills and supplier invoices only of their own shop, the rest (shops, stock,
-- customers, suppliers ...) of the whole account
drop policy if exists rows_read on public.sync_rows;
create policy rows_read on public.sync_rows for select using (
  org_id = my_org() and (
    my_role() = 'owner'
    or (not owner_only(tbl)
        and (tbl not in ('invoices', 'invoice_lines', 'purchases', 'purchase_lines') or shop_uid = my_shop()))));

-- add: the owner anything; staff only rows of their shop (or rows of no shop: customers, products ...), never a delete
drop policy if exists rows_add on public.sync_rows;
create policy rows_add on public.sync_rows for insert with check (
  org_id = my_org() and (
    my_role() = 'owner'
    or (not owner_only(tbl) and not deleted and (shop_uid is null or shop_uid = my_shop()))));

-- change: the owner anything; staff only rows that were in their shop (a stock item they send to another shop is
-- allowed), never a delete
drop policy if exists rows_change on public.sync_rows;
create policy rows_change on public.sync_rows for update using (
  org_id = my_org() and (
    my_role() = 'owner'
    or (not owner_only(tbl) and (shop_uid is null or shop_uid = my_shop()))))
  with check (org_id = my_org() and (my_role() = 'owner' or not deleted));

-- counters only through next_number()
drop policy if exists counters_none on public.counters;
create policy counters_none on public.counters for select using (false);

grant execute on function public.ensure_member(), public.invite_staff(text, text, text), public.invite_staff_phone(text, text, text),
  public.next_number(text, integer), public.push_rows(jsonb) to authenticated;
