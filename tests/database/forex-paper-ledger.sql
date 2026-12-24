begin;
insert into auth.users(id) values ('63ce8818-f8fa-4b5e-ae22-7ce5085a5187');
do $$ begin
  if has_table_privilege('anon','public.zerion_forex_paper_ledgers','SELECT') or
     has_table_privilege('authenticated','public.zerion_forex_paper_ledgers','UPDATE') or
     has_table_privilege('authenticated','public.zerion_forex_paper_ledgers','INSERT') then
    raise exception 'Public access to internal Forex ledger';
  end if;
end $$;
set local role service_role;
insert into public.zerion_forex_paper_ledgers(owner_id,ledger) values
('63ce8818-f8fa-4b5e-ae22-7ce5085a5187','{"version":1,"currency":"USD","balanceCents":100000,"positions":[],"history":[],"requests":{}}');
do $$ declare affected integer; begin
  update public.zerion_forex_paper_ledgers set revision=1 where owner_id='63ce8818-f8fa-4b5e-ae22-7ce5085a5187' and revision=0;
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'First revision did not commit'; end if;
  update public.zerion_forex_paper_ledgers set revision=1 where owner_id='63ce8818-f8fa-4b5e-ae22-7ce5085a5187' and revision=0;
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'Stale revision was accepted'; end if;
end $$;
reset role;
rollback;
