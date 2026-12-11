# Cloud clean-up notes (to run later)

Written 2026-12-11. Problem: a second owner signed in on a device that still had another account's data,
and that data (shops, stock, bills) was uploaded into his own cloud account. On a new device he then saw
those shops as well.

Already fixed in the app (src/sync.js, 2026-12-11):
- the device remembers which account its data belongs to (`kv.data_org`) and clears itself when a
  different account signs in;
- sync only pulls rows of the signed-in account (`.eq('org_id', ...)`).

What is still left: the copy that already sits in his cloud account. Run the steps below in
Supabase -> SQL Editor -> New query. Supabase shows only the last result, so run each query on its own.

## 1. Check (changes nothing)

Which shops are in which account:
```sql
select s.org_id,
       s.data->>'name'  as shop,
       s.data->>'gstin' as gstin,
       (select string_agg(coalesce(m.email, m.phone) || ' (' || m.role || ')', ', ')
          from public.members m where m.org_id = s.org_id) as people_in_this_account
from public.sync_rows s
where s.tbl = 'shops' and not s.deleted
order by 1;
```

Safety rules are on (all five must say `true`):
```sql
select relname as table_name, relrowsecurity as rules_on
from pg_class where relname in ('sync_rows', 'members', 'invites', 'phone_invites', 'counters');
```

Checked on 2026-12-11: the rules list (`pg_policies`) was correct: counters_none, invites_owner,
members_read, phone_invites_owner, rows_add, rows_change, rows_read.

## 2. Clear the copy from his account

Only if query 1 shows your shop names next to HIS e-mail (or mobile), and he has NOT made real bills
or stock of his own yet (otherwise ask Claude for a version that keeps them).

Put his e-mail in. If he logs in by mobile, use `phone = '91XXXXXXXXXX'` instead of `email = '...'`.
```sql
update public.sync_rows
set deleted = true, server_at = clock_timestamp(), updated_at = now()
where org_id = (select org_id from public.members
                where email = 'his-email@example.com' and org_id = user_id)
  and not deleted;
```
- `org_id = user_id` = only the account he created himself, never yours.
- Rows are marked deleted (not removed), so his device also removes them at its next sync.

## 3. Check again

Run query 1 again: his e-mail should no longer be next to any shop.

## 4. His device

1. Use the updated app (browser: F5 after the push; phone: new APK).
2. Cloud sync -> Sync now: the copied shops, stock and bills disappear.
3. He goes through the GST setup and adds his own shop.

Note: do NOT add him under Cloud sync -> Owners and staff -> Owner if each owner should keep separate
shops and data. That option is only for a partner who shares the same shop data.

## Staff login that was asked for a GSTIN (2026-12-11)

A staff login that signed in BEFORE the owner added it (or with a different e-mail) became the owner of a
new, empty account, so the app asked for a GSTIN. Check:
```sql
select email, phone, role, org_id, shop_uid, (org_id = user_id) as own_account from public.members;
select email, role, shop_uid from public.invites;
```
Staff should show `role = staff` and the SAME org_id as the owner. If the staff e-mail shows `owner` with
`own_account = true`, clear that empty account (put the staff e-mail in):
```sql
update public.sync_rows set deleted = true, server_at = clock_timestamp(), updated_at = now()
where org_id = (select org_id from public.members where email = 'staff-email@example.com' and org_id = user_id)
  and not deleted;
delete from public.members where email = 'staff-email@example.com' and org_id = user_id;
```
Then: owner adds the e-mail as Staff in Cloud sync (if not in `invites` yet), staff logs out and signs in again.
