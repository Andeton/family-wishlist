-- Свободная раскладка доски: карточку можно перетащить и изменить её размер.
-- Раскладка общая для семьи и своя для широкого и узкого экрана:
--   board = { "wide": {"x":…, "y":…, "w":…, "t":…}, "narrow": {…} }
-- x, y, w заданы в долях ширины доски; t: когда карточку трогали (для порядка наложения).
alter table wishes add column board jsonb not null default '{}';

create function place_wish(p_viewer uuid, p_wish uuid, p_layout text, p_x real, p_y real, p_w real) returns void
language plpgsql set search_path = public, pg_temp as $$
declare w wishes := wish_for_member(p_viewer, p_wish);
        cw real;
begin
  if p_layout not in ('wide', 'narrow') then raise exception 'forbidden'; end if;
  cw := least(greatest(p_w, 0.06), 1);
  update wishes
     set board = board || jsonb_build_object(p_layout, jsonb_build_object(
           'x', least(greatest(p_x, 0), 1 - cw), 'y', least(greatest(p_y, 0), 40), 'w', cw,
           't', extract(epoch from clock_timestamp())))
   where id = p_wish;
end $$;

-- Вернуть авторасстановку для одного вида экрана.
create function reset_board(p_viewer uuid, p_layout text) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  if p_layout not in ('wide', 'narrow') then raise exception 'forbidden'; end if;
  update wishes set board = board - p_layout
   where family_id = (select family_id from members where id = p_viewer) and board ? p_layout;
end $$;

revoke execute on function place_wish(uuid, uuid, text, real, real, real), reset_board(uuid, text) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke execute on function place_wish(uuid, uuid, text, real, real, real), reset_board(uuid, text) from %I', r);
    end if;
  end loop;
  foreach r in array array['service_role', 'wishlist_app'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant execute on function place_wish(uuid, uuid, text, real, real, real), reset_board(uuid, text) to %I', r);
    end if;
  end loop;
end $$;
