-- Фиксируем search_path у всех функций приложения: имена таблиц внутри них
-- всегда разрешаются в схеме public, что бы ни было выставлено у вызывающей роли.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f);
  end loop;
end $$;
