-- Семейный вишлист: схема, правила видимости и операции.
--
-- Модель доступа: клиент никогда не ходит в базу напрямую. Все запросы делает сервер Next.js
-- под своей ролью, а правила «кто что видит» живут здесь, в функциях. На всех таблицах включён
-- RLS без единой политики, так что ключи anon / authenticated ничего не читают и не пишут.

create type member_role as enum ('admin', 'adult', 'child');
create type wish_kind   as enum ('thing', 'experience', 'goal');
create type wish_status as enum ('active', 'done', 'archived');

create table families (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table members (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references families on delete cascade,
  telegram_id bigint unique,
  name        text not null check (char_length(name) between 1 and 60),
  role        member_role not null default 'adult',
  color       text not null default '#7fb6ee' check (color ~ '^#[0-9a-f]{6}$'),
  birthday    date,
  theme       text not null default 'cork',
  created_at  timestamptz not null default now()
);
create index on members (family_id);

create table wishes (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families on delete cascade,
  owner_id      uuid references members on delete cascade,   -- null: общее желание семьи
  created_by    uuid references members on delete set null,
  kind          wish_kind not null default 'thing',
  title         text not null check (char_length(title) between 1 and 200),
  description   text check (char_length(description) <= 2000),
  url           text check (char_length(url) <= 2000),
  site          text check (char_length(site) <= 200),
  image_path    text check (char_length(image_path) <= 2000),
  price         numeric(12,2) check (price >= 0),
  currency      text not null default 'RUB' check (currency ~ '^[A-Z]{3}$'),
  priority      smallint not null default 2 check (priority between 1 and 3),
  due_date      date,
  status        wish_status not null default 'active',
  goal_current  integer,
  goal_target   integer,
  goal_unit     text check (char_length(goal_unit) <= 30),
  tg_message_id bigint,                                       -- ответ бота, чтобы привязать присланное следом фото
  created_at    timestamptz not null default now(),
  done_at       timestamptz,
  check (kind <> 'goal' or (goal_target > 0 and goal_current between 0 and goal_target))
);
create index on wishes (family_id, status);
create index on wishes (owner_id);
create index on wishes (created_by, tg_message_id);

create table guest_links (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families on delete cascade,
  owner_id      uuid not null references members on delete cascade,  -- чей список показываем
  token_hash    bytea not null unique,                               -- sha256 от токена; сам токен не храним
  hide_prices   boolean not null default true,
  allow_reserve boolean not null default true,
  expires_at    timestamptz,
  revoked_at    timestamptz,
  created_by    uuid references members on delete set null,
  created_at    timestamptz not null default now()
);

create table reservations (
  wish_id       uuid primary key references wishes on delete cascade,  -- одна бронь на желание
  member_id     uuid references members on delete cascade,
  guest_link_id uuid references guest_links on delete cascade,
  guest_name    text check (char_length(guest_name) between 1 and 60),
  created_at    timestamptz not null default now(),
  check ((member_id is not null) <> (guest_link_id is not null)),
  check ((guest_link_id is null) = (guest_name is null))
);

create table contributions (
  id         uuid primary key default gen_random_uuid(),
  wish_id    uuid not null references wishes on delete cascade,
  member_id  uuid not null references members on delete cascade,
  amount     numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index on contributions (wish_id);

create table comments (
  id         uuid primary key default gen_random_uuid(),
  wish_id    uuid not null references wishes on delete cascade,
  author_id  uuid not null references members on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index on comments (wish_id, created_at);

create table cheers (
  wish_id    uuid not null references wishes on delete cascade,
  member_id  uuid not null references members on delete cascade,
  created_at timestamptz not null default now(),
  primary key (wish_id, member_id)
);

create table invites (
  token_hash bytea primary key,
  family_id  uuid not null references families on delete cascade,
  role       member_role not null default 'adult',
  created_by uuid references members on delete set null,
  expires_at timestamptz not null,
  used_by    uuid references members on delete set null,
  used_at    timestamptz
);

create table login_tokens (
  token_hash bytea primary key,
  member_id  uuid not null references members on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz
);

-- ---------------------------------------------------------------------------
-- Видимость
-- ---------------------------------------------------------------------------

-- Сюрприз: пока желание активно, его владелец не видит брони, сборы и обсуждение.
-- Цели и общие желания семьи сюрпризом не бывают.
create function wish_is_secret_for(w wishes, p_viewer uuid) returns boolean
language sql immutable as $$
  select w.owner_id is not null and w.owner_id = p_viewer and w.status = 'active' and w.kind <> 'goal'
$$;

-- Желание, если зритель из той же семьи; иначе ошибка not_found.
create function wish_for_member(p_viewer uuid, p_wish uuid) returns wishes
language plpgsql stable as $$
declare w wishes;
begin
  select x.* into w from wishes x join members m on m.family_id = x.family_id
   where x.id = p_wish and m.id = p_viewer;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return w;
end $$;

-- Все желания семьи глазами одного человека.
create function wishes_for_viewer(p_viewer uuid) returns table (
  id uuid, owner_id uuid, kind wish_kind, title text, description text, url text, site text,
  image_path text, price numeric, currency text, priority smallint, due_date date, status wish_status,
  goal_current integer, goal_target integer, goal_unit text, created_at timestamptz, done_at timestamptz,
  is_mine boolean, is_secret boolean, reserved boolean, reserved_by uuid, reserved_guest text,
  pool_total numeric, comments_count integer, cheers_count integer, i_cheer boolean
) language sql stable as $$
  select w.id, w.owner_id, w.kind, w.title, w.description, w.url, w.site, w.image_path, w.price, w.currency,
         w.priority, w.due_date, w.status, w.goal_current, w.goal_target, w.goal_unit, w.created_at, w.done_at,
         coalesce(w.owner_id = p_viewer, false),
         s.secret,
         case when s.secret then null else r.wish_id is not null end,
         case when s.secret then null else r.member_id end,
         case when s.secret then null else r.guest_name end,
         case when s.secret then null else coalesce((select sum(c.amount) from contributions c where c.wish_id = w.id), 0) end,
         case when s.secret then null else (select count(*)::int from comments c where c.wish_id = w.id) end,
         (select count(*)::int from cheers c where c.wish_id = w.id),
         exists (select 1 from cheers c where c.wish_id = w.id and c.member_id = p_viewer)
    from members v
    join wishes w on w.family_id = v.family_id
    cross join lateral (select wish_is_secret_for(w, p_viewer) as secret) s
    left join reservations r on r.wish_id = w.id
   where v.id = p_viewer and w.status <> 'archived'
$$;

-- Обсуждения и взносы по всей семье, без тех, что спрятаны от зрителя.
create function comments_for_viewer(p_viewer uuid) returns table (
  wish_id uuid, id uuid, author_id uuid, body text, created_at timestamptz
) language sql stable as $$
  select c.wish_id, c.id, c.author_id, c.body, c.created_at
    from members v join wishes w on w.family_id = v.family_id join comments c on c.wish_id = w.id
   where v.id = p_viewer and not wish_is_secret_for(w, p_viewer)
   order by c.created_at
$$;

create function contributions_for_viewer(p_viewer uuid) returns table (
  wish_id uuid, member_id uuid, amount numeric
) language sql stable as $$
  select c.wish_id, c.member_id, sum(c.amount)
    from members v join wishes w on w.family_id = v.family_id join contributions c on c.wish_id = w.id
   where v.id = p_viewer and not wish_is_secret_for(w, p_viewer)
   group by c.wish_id, c.member_id
$$;

-- ---------------------------------------------------------------------------
-- Операции члена семьи
-- ---------------------------------------------------------------------------

create function reserve_wish(p_viewer uuid, p_wish uuid) returns void
language plpgsql as $$
declare w wishes := wish_for_member(p_viewer, p_wish);
begin
  if w.status <> 'active' or w.kind = 'goal' or w.owner_id is null or w.owner_id = p_viewer then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if exists (select 1 from contributions c where c.wish_id = p_wish) then
    raise exception 'pool_started' using errcode = 'P0001';
  end if;
  begin
    insert into reservations (wish_id, member_id) values (p_wish, p_viewer);
  exception when unique_violation then
    raise exception 'already_reserved' using errcode = 'P0001';
  end;
end $$;

create function unreserve_wish(p_viewer uuid, p_wish uuid) returns void
language sql as $$
  delete from reservations where wish_id = p_wish and member_id = p_viewer
$$;

create function contribute_to_wish(p_viewer uuid, p_wish uuid, p_amount numeric) returns void
language plpgsql as $$
declare w wishes := wish_for_member(p_viewer, p_wish);
begin
  if w.status <> 'active' or w.kind = 'goal' or w.price is null or w.owner_id = p_viewer then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if exists (select 1 from reservations r where r.wish_id = p_wish) then
    raise exception 'already_reserved' using errcode = 'P0001';
  end if;
  insert into contributions (wish_id, member_id, amount) values (p_wish, p_viewer, p_amount);
end $$;

create function add_comment(p_viewer uuid, p_wish uuid, p_body text) returns void
language plpgsql as $$
declare w wishes := wish_for_member(p_viewer, p_wish);
begin
  if wish_is_secret_for(w, p_viewer) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  insert into comments (wish_id, author_id, body) values (p_wish, p_viewer, p_body);
end $$;

create function toggle_cheer(p_viewer uuid, p_wish uuid) returns void
language plpgsql as $$
declare w wishes := wish_for_member(p_viewer, p_wish);
begin
  if w.kind <> 'goal' or w.owner_id = p_viewer then raise exception 'forbidden' using errcode = 'P0001'; end if;
  delete from cheers where wish_id = p_wish and member_id = p_viewer;
  if not found then insert into cheers (wish_id, member_id) values (p_wish, p_viewer); end if;
end $$;

-- Править желание может владелец; общее желание семьи может править любой её участник.
create function wish_for_owner(p_viewer uuid, p_wish uuid) returns wishes
language plpgsql stable as $$
declare w wishes := wish_for_member(p_viewer, p_wish);
begin
  if w.owner_id is not null and w.owner_id <> p_viewer then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  return w;
end $$;

create function advance_goal(p_viewer uuid, p_wish uuid) returns void
language plpgsql as $$
declare w wishes := wish_for_owner(p_viewer, p_wish);
begin
  if w.kind <> 'goal' or w.status <> 'active' then raise exception 'forbidden' using errcode = 'P0001'; end if;
  update wishes set goal_current = least(goal_current + 1, goal_target) where id = p_wish;
end $$;

create function complete_wish(p_viewer uuid, p_wish uuid) returns void
language plpgsql as $$
declare w wishes := wish_for_owner(p_viewer, p_wish);
begin
  update wishes set status = 'done', done_at = now() where id = p_wish and status = 'active';
end $$;

create function archive_wish(p_viewer uuid, p_wish uuid) returns void
language plpgsql as $$
declare w wishes := wish_for_owner(p_viewer, p_wish);
begin
  update wishes set status = 'archived' where id = p_wish;
end $$;

-- ---------------------------------------------------------------------------
-- Гости по ссылке: видят один список, без имён дарителей
-- ---------------------------------------------------------------------------

create function guest_link_by_token(p_token_hash bytea) returns guest_links
language plpgsql stable as $$
declare l guest_links;
begin
  select * into l from guest_links
   where token_hash = p_token_hash and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return l;
end $$;

create function wishes_for_guest(p_token_hash bytea) returns table (
  id uuid, kind wish_kind, title text, description text, url text, site text, image_path text,
  price numeric, currency text, due_date date, reserved boolean, reserved_by_this_link boolean
) language plpgsql stable as $$
declare l guest_links := guest_link_by_token(p_token_hash);
begin
  return query
    select w.id, w.kind, w.title, w.description, w.url, w.site, w.image_path,
           case when l.hide_prices then null else w.price end, w.currency, w.due_date,
           r.wish_id is not null or exists (select 1 from contributions c where c.wish_id = w.id),
           coalesce(r.guest_link_id = l.id, false)
      from wishes w left join reservations r on r.wish_id = w.id
     where w.owner_id = l.owner_id and w.status = 'active' and w.kind <> 'goal'
     order by w.priority desc, w.created_at;
end $$;

create function guest_reserve(p_token_hash bytea, p_wish uuid, p_name text) returns void
language plpgsql as $$
declare l guest_links := guest_link_by_token(p_token_hash);
begin
  if not l.allow_reserve then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if not exists (select 1 from wishes w where w.id = p_wish and w.owner_id = l.owner_id
                   and w.status = 'active' and w.kind <> 'goal') then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from contributions c where c.wish_id = p_wish) then
    raise exception 'already_reserved' using errcode = 'P0001';
  end if;
  begin
    insert into reservations (wish_id, guest_link_id, guest_name) values (p_wish, l.id, p_name);
  exception when unique_violation then
    raise exception 'already_reserved' using errcode = 'P0001';
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Закрываем прямой доступ
-- ---------------------------------------------------------------------------

alter table families      enable row level security;
alter table members       enable row level security;
alter table wishes        enable row level security;
alter table guest_links   enable row level security;
alter table reservations  enable row level security;
alter table contributions enable row level security;
alter table comments      enable row level security;
alter table cheers        enable row level security;
alter table invites       enable row level security;
alter table login_tokens  enable row level security;

-- Функции по умолчанию может вызывать кто угодно, а Supabase публикует их через REST.
revoke execute on all functions in schema public from public;
alter default privileges in schema public revoke execute on functions from public;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke execute on all functions in schema public from %I', r);
      execute format('alter default privileges in schema public revoke all on tables from %I', r);
      execute format('alter default privileges in schema public revoke execute on functions from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
