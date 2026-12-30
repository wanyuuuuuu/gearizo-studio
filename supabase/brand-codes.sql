-- Gearizo: content codes per brand. MLL items keep GZ001, GZ002 …; Hofmann items get HF001, HF002 …;
-- Tayarlo items get TY001, TY002 …
-- Unique across all teams. A code never changes once given, because NAS files are named with it. Safe to run again.
-- Run in Supabase: SQL Editor → New query → paste → Run.
create or replace function public.items_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; p text;
begin
  if new.collection <> 'items' then return new; end if;
  -- an item that already has a code keeps it
  if tg_op = 'UPDATE' and coalesce(old.data ->> 'code', '') ~ '^(GZ|HF|TY)[0-9]{3,5}$' then
    if new.data ->> 'code' is distinct from old.data ->> 'code' then
      new.data := jsonb_set(new.data, '{code}', to_jsonb(old.data ->> 'code'));
    end if;
    return new;
  end if;
  p := case new.data ->> 'brand' when 'hofmann' then 'HF' when 'tayarlo' then 'TY' else 'GZ' end;
  -- keep the code the app chose when it has the brand's prefix and no other item has it
  if coalesce(new.data ->> 'code', '') ~ ('^' || p || '[0-9]{3,5}$') and not exists (
       select 1 from public.docs where collection = 'items' and id <> new.id and data ->> 'code' = new.data ->> 'code') then
    return new;
  end if;
  -- otherwise the brand's next free number
  perform pg_advisory_xact_lock(hashtext('gearizo-item-code-' || p));
  select coalesce(max(substring(data ->> 'code' from 3)::int), 0) + 1 into n
    from public.docs where collection = 'items' and id <> new.id and data ->> 'code' ~ ('^' || p || '[0-9]{3,5}$');
  new.data := jsonb_set(coalesce(new.data, '{}'::jsonb), '{code}', to_jsonb(p || lpad(n::text, 3, '0')));
  return new;
end $$;

drop trigger if exists docs_code on public.docs;
create trigger docs_code before insert or update on public.docs
  for each row execute function public.items_code();
