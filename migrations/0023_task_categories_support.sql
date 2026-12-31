-- YouTube Work + Campaign Work were rejected by the original tasks.category check
-- (calling/app/review/qr only). Widen it without dropping older categories.
alter table tasks drop constraint if exists tasks_category_check;
alter table tasks drop constraint if exists task_category_check;
alter table tasks add constraint tasks_category_check
  check (category in ('calling', 'app', 'review', 'qr', 'yt', 'campaign'));

-- Turn the new categories on once. Later admin toggles are left alone.
update platform_settings
set categories = (
  select coalesce(jsonb_agg(elem), '[]'::jsonb)
  from (
    select distinct elem from (
      select jsonb_array_elements_text(categories) as elem
      union all select 'yt'
      union all select 'campaign'
    ) u
  ) s
)
where id = 1
  and (not (categories ? 'yt') or not (categories ? 'campaign'));

-- One support conversation per user. Messages stay on that thread.
create table if not exists support_threads (
  id text primary key,
  user_id text not null references profiles (user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'replied', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id)
);

create table if not exists support_messages (
  id text primary key,
  thread_id text not null references support_threads (id) on delete cascade,
  sender_role text not null check (sender_role in ('user', 'admin')),
  sender_id text not null,
  body text not null,
  client_token text,
  created_at timestamptz not null default now()
);

create unique index if not exists support_messages_token_uidx
  on support_messages (client_token) where client_token is not null;
create index if not exists support_messages_thread_idx on support_messages (thread_id, created_at);
