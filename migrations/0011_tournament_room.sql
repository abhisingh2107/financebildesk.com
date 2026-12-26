-- Tournament custom room credentials (staff publish / player provide)
alter table tournaments
  add column if not exists room_id text,
  add column if not exists room_password text,
  add column if not exists room_published_at timestamptz,
  add column if not exists room_request_user_id text references profiles (user_id),
  add column if not exists pending_room_id text,
  add column if not exists pending_room_password text,
  add column if not exists pending_room_by text references profiles (user_id),
  add column if not exists pending_room_at timestamptz;
