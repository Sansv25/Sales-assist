create table if not exists settings (
  id int primary key default 1,
  seller_name text not null default '',
  whatsapp text not null default '',
  tone text not null default 'santai',
  interval_minutes int not null default 10,
  active_from time not null default '08:00',
  active_to time not null default '21:00',
  daily_cap int not null default 12,
  uniqueness_window_days int not null default 7,
  paused boolean not null default true,
  check (id = 1)
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  speed_mbps int not null,
  price_monthly int not null,
  install_fee int,
  target text not null check (target in ('rumah','kos')),
  notes text,
  active boolean not null default true
);

create table if not exists areas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  notes text,
  active boolean not null default true
);

create table if not exists promos (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  valid_from date,
  valid_to date,
  active boolean not null default true
);

create table if not exists cards (
  id uuid primary key default gen_random_uuid(),
  package_id uuid references packages(id),
  area_id uuid references areas(id),
  promo_id uuid references promos(id),
  target text not null,
  uniq_key text not null,
  layout text,
  palette text,
  headline text,
  title text,
  description text,
  image_path text,
  status text not null default 'menunggu'
    check (status in ('menunggu','diposting','dilewati','gagal')),
  fail_reason text,
  created_at timestamptz not null default now(),
  posted_at timestamptz
);
create index if not exists cards_uniq_key_created_at_idx on cards (uniq_key, created_at desc);

create table if not exists prospects (
  id uuid primary key default gen_random_uuid(),
  label text,
  source_text text not null,
  draft_comments jsonb,
  draft_dms jsonb,
  status text not null default 'baru'
    check (status in ('baru','dihubungi','follow-up','closing','tidak minat')),
  note text,
  followup_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists templates (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  sort int not null default 0
);

create table if not exists reference_images (
  id uuid primary key default gen_random_uuid(),
  image_path text not null,
  note text,
  created_at timestamptz not null default now()
);

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
