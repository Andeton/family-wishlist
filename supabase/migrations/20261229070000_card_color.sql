-- Свой цвет карточки. Пока он не задан, карточка красится в цвет владельца желания.
-- Цвет виден всей семье и ничего не говорит о подарке, поэтому менять его может любой член семьи.
alter table wishes add column color text check (color ~ '^#[0-9a-f]{6}$');
-- Сохранённые оттенки человека: его личная палитра, не больше 12.
alter table members add column palette text[] not null default '{}'
  check (cardinality(palette) <= 12 and array_to_string(palette, '') ~ '^(#[0-9a-f]{6})*$');

create function set_wish_color(p_viewer uuid, p_wish uuid, p_color text) returns void
language plpgsql set search_path = public, pg_temp as $$
declare w wishes := wish_for_member(p_viewer, p_wish);
begin
  update wishes set color = lower(p_color) where id = w.id;
end $$;

revoke execute on function set_wish_color(uuid, uuid, text) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke execute on function set_wish_color(uuid, uuid, text) from %I', r);
    end if;
  end loop;
  foreach r in array array['service_role', 'wishlist_app'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant execute on function set_wish_color(uuid, uuid, text) to %I', r);
    end if;
  end loop;
end $$;
