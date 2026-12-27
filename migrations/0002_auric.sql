-- Auric task desk: profiles, tasks, proofs, wallets, withdrawals.
-- Money is integer paise. Credits and holds run inside SQL functions so a
-- pooled connection still commits them atomically.

create table if not exists platform_settings (
  id int primary key default 1 check (id = 1),
  site_name text not null default 'Auric',
  min_withdraw_cents int not null default 2000 check (min_withdraw_cents > 0),
  max_withdraw_cents int not null default 5000000 check (max_withdraw_cents >= min_withdraw_cents),
  registration_open boolean not null default true,
  maintenance_mode boolean not null default false,
  categories jsonb not null default '["calling","app","review","qr"]'::jsonb,
  payment_methods jsonb not null default '["upi","bank"]'::jsonb,
  updated_at timestamptz not null default now()
);

insert into platform_settings (id) values (1) on conflict (id) do nothing;

create table if not exists profiles (
  user_id text primary key references "user" ("id") on delete cascade,
  display_name text not null,
  avatar_data text,
  role text not null default 'user' check (role in ('user', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

create table if not exists wallets (
  user_id text primary key references "user" ("id") on delete cascade,
  available_cents int not null default 0 check (available_cents >= 0),
  pending_cents int not null default 0 check (pending_cents >= 0),
  earned_cents int not null default 0 check (earned_cents >= 0),
  withdrawn_cents int not null default 0 check (withdrawn_cents >= 0)
);

create table if not exists tasks (
  id text primary key,
  category text not null check (category in ('calling', 'app', 'review', 'qr')),
  title text not null,
  description text not null,
  instructions text not null,
  reward_cents int not null check (reward_cents > 0),
  contact_number text,
  external_link text,
  image_data text,
  starts_at timestamptz not null default now(),
  deadline timestamptz not null,
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tasks_category_idx on tasks (category, active);

create table if not exists submissions (
  id text primary key,
  task_id text not null references tasks (id) on delete cascade,
  user_id text not null references "user" ("id") on delete cascade,
  reward_cents int not null check (reward_cents > 0),
  status text not null check (status in ('pending', 'approved', 'rejected')),
  proof_note text,
  proof_url text,
  proof_image text,
  rejection_reason text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, user_id)
);

create index if not exists submissions_user_idx on submissions (user_id, status);
create index if not exists submissions_status_idx on submissions (status, created_at desc);

create table if not exists withdrawals (
  id text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  amount_cents int not null check (amount_cents > 0),
  method text not null check (method in ('upi', 'bank')),
  upi_id text,
  account_holder text,
  bank_name text,
  account_number text,
  ifsc text,
  status text not null check (status in ('pending', 'approved', 'processing', 'paid', 'rejected')),
  note text,
  utr text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists withdrawals_one_open
  on withdrawals (user_id)
  where status in ('pending', 'approved', 'processing');

create index if not exists withdrawals_status_idx on withdrawals (status, created_at desc);

create table if not exists ledger (
  id text primary key,
  user_id text not null,
  kind text not null check (kind in ('credit', 'hold', 'refund', 'payout')),
  amount_cents int not null check (amount_cents > 0),
  ref_type text,
  ref_id text,
  note text,
  created_at timestamptz not null default now()
);

create unique index if not exists ledger_reward_once
  on ledger (ref_id)
  where kind = 'credit' and ref_type = 'submission';

create index if not exists ledger_user_idx on ledger (user_id, created_at desc);

create table if not exists notifications (
  id text primary key,
  user_id text not null,
  title text not null,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx on notifications (user_id, created_at desc);

create or replace function submit_proof(
  p_id text,
  p_user text,
  p_task text,
  p_note text,
  p_url text,
  p_image text
) returns text
language plpgsql
as $fn$
declare
  v_status text;
  v_reward int;
  v_active boolean;
  v_start timestamptz;
  v_deadline timestamptz;
  v_category text;
  v_existing text;
  v_maint boolean;
  v_cats jsonb;
begin
  select status into v_status from profiles where user_id = p_user;
  if v_status is null then return 'no_profile'; end if;
  if v_status <> 'active' then return 'suspended'; end if;

  select maintenance_mode, categories into v_maint, v_cats from platform_settings where id = 1;
  if v_maint then return 'maintenance'; end if;

  if p_image is not null and length(p_image) > 450000 then return 'image_too_large'; end if;
  if coalesce(length(trim(p_note)), 0) = 0
     and coalesce(length(trim(p_url)), 0) = 0
     and coalesce(length(p_image), 0) = 0 then
    return 'proof_required';
  end if;

  select reward_cents, active, starts_at, deadline, category
    into v_reward, v_active, v_start, v_deadline, v_category
  from tasks where id = p_task for update;

  if not found or not v_active then return 'unavailable'; end if;
  if v_category not in (select jsonb_array_elements_text(v_cats)) then return 'unavailable'; end if;
  if now() < v_start or now() > v_deadline then return 'closed'; end if;

  select status into v_existing from submissions where task_id = p_task and user_id = p_user for update;
  if v_existing = 'approved' then return 'already_done'; end if;
  if v_existing = 'pending' then return 'already_pending'; end if;

  if v_existing = 'rejected' then
    update submissions
      set status = 'pending',
          reward_cents = v_reward,
          proof_note = nullif(trim(p_note), ''),
          proof_url = nullif(trim(p_url), ''),
          proof_image = p_image,
          rejection_reason = null,
          reviewed_by = null,
          reviewed_at = null,
          updated_at = now()
    where task_id = p_task and user_id = p_user;
  else
    insert into submissions (
      id, task_id, user_id, reward_cents, status, proof_note, proof_url, proof_image
    ) values (
      p_id, p_task, p_user, v_reward, 'pending',
      nullif(trim(p_note), ''), nullif(trim(p_url), ''), p_image
    );
  end if;

  update wallets
    set pending_cents = pending_cents + v_reward
  where user_id = p_user;

  insert into notifications (id, user_id, title, body)
  values (
    p_id || '-n',
    p_user,
    'Proof received',
    'Your submission is waiting for a reviewer.'
  );

  return 'ok';
end;
$fn$;

create or replace function review_submission(
  p_id text,
  p_admin text,
  p_decision text,
  p_reason text
) returns text
language plpgsql
as $fn$
declare
  v_user text;
  v_status text;
  v_reward int;
  v_title text;
begin
  select s.user_id, s.status, s.reward_cents, t.title
    into v_user, v_status, v_reward, v_title
  from submissions s
  join tasks t on t.id = s.task_id
  where s.id = p_id
  for update of s;

  if not found then return 'missing'; end if;
  if v_status <> 'pending' then return 'already_reviewed'; end if;

  if p_decision = 'rejected' then
    if coalesce(length(trim(p_reason)), 0) < 3 then return 'reason_required'; end if;
    update submissions
      set status = 'rejected',
          rejection_reason = trim(p_reason),
          reviewed_by = p_admin,
          reviewed_at = now(),
          updated_at = now()
    where id = p_id;
    update wallets
      set pending_cents = greatest(0, pending_cents - v_reward)
    where user_id = v_user;
    insert into notifications (id, user_id, title, body)
    values (p_id || '-rej', v_user, 'Submission rejected', trim(p_reason));
    return 'ok';
  end if;

  if p_decision <> 'approved' then return 'bad_decision'; end if;

  update submissions
    set status = 'approved',
        rejection_reason = null,
        reviewed_by = p_admin,
        reviewed_at = now(),
        updated_at = now()
  where id = p_id and status = 'pending';

  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note)
  values (
    'credit-' || p_id, v_user, 'credit', v_reward, 'submission', p_id,
    'Reward: ' || v_title
  );

  update wallets
    set available_cents = available_cents + v_reward,
        earned_cents = earned_cents + v_reward,
        pending_cents = greatest(0, pending_cents - v_reward)
  where user_id = v_user;

  insert into notifications (id, user_id, title, body)
  values (
    p_id || '-ok',
    v_user,
    'Reward added',
    v_title || ' was approved and added to your available balance.'
  );

  return 'ok';
exception
  when unique_violation then
    return 'duplicate_reward';
end;
$fn$;

create or replace function request_withdrawal(
  p_id text,
  p_user text,
  p_amount int,
  p_method text,
  p_upi text,
  p_holder text,
  p_bank text,
  p_account text,
  p_ifsc text
) returns text
language plpgsql
as $fn$
declare
  v_status text;
  v_avail int;
  v_min int;
  v_max int;
  v_methods jsonb;
  v_maint boolean;
  v_open int;
begin
  select status into v_status from profiles where user_id = p_user for update;
  if v_status is null then return 'no_profile'; end if;
  if v_status <> 'active' then return 'suspended'; end if;

  select maintenance_mode, min_withdraw_cents, max_withdraw_cents, payment_methods
    into v_maint, v_min, v_max, v_methods
  from platform_settings where id = 1;
  if v_maint then return 'maintenance'; end if;
  if p_amount < v_min then return 'below_min'; end if;
  if p_amount > v_max then return 'above_max'; end if;
  if p_method not in (select jsonb_array_elements_text(v_methods)) then return 'method_disabled'; end if;
  if p_method = 'upi' and coalesce(length(trim(p_upi)), 0) < 5 then return 'upi_required'; end if;
  if p_method = 'bank' and (
    coalesce(length(trim(p_holder)), 0) < 2
    or coalesce(length(trim(p_account)), 0) < 6
    or coalesce(length(trim(p_ifsc)), 0) < 8
  ) then return 'bank_required'; end if;

  select available_cents into v_avail from wallets where user_id = p_user for update;
  if v_avail is null then return 'no_wallet'; end if;

  select count(*) into v_open from withdrawals
  where user_id = p_user and status in ('pending', 'approved', 'processing');
  if v_open > 0 then return 'duplicate'; end if;
  if v_avail < p_amount then return 'insufficient'; end if;

  update wallets set available_cents = available_cents - p_amount where user_id = p_user;

  insert into withdrawals (
    id, user_id, amount_cents, method, upi_id, account_holder, bank_name, account_number, ifsc, status
  ) values (
    p_id, p_user, p_amount, p_method,
    nullif(trim(p_upi), ''), nullif(trim(p_holder), ''), nullif(trim(p_bank), ''),
    nullif(trim(p_account), ''), nullif(upper(trim(p_ifsc)), ''), 'pending'
  );

  insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note)
  values (p_id || '-hold', p_user, 'hold', p_amount, 'withdrawal', p_id, 'Reserved for withdrawal');

  return 'ok';
exception
  when unique_violation then
    return 'duplicate';
end;
$fn$;

create or replace function act_withdrawal(
  p_id text,
  p_admin text,
  p_action text,
  p_note text,
  p_utr text
) returns text
language plpgsql
as $fn$
declare
  v_user text;
  v_amount int;
  v_status text;
begin
  select user_id, amount_cents, status
    into v_user, v_amount, v_status
  from withdrawals where id = p_id for update;
  if not found then return 'missing'; end if;

  if p_action = 'reject' then
    if v_status not in ('pending', 'approved', 'processing') then return 'bad_status'; end if;
    update wallets set available_cents = available_cents + v_amount where user_id = v_user;
    update withdrawals
      set status = 'rejected',
          note = nullif(trim(p_note), ''),
          updated_at = now()
    where id = p_id;
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note)
    values (
      p_id || '-refund', v_user, 'refund', v_amount, 'withdrawal', p_id,
      coalesce(nullif(trim(p_note), ''), 'Withdrawal rejected — amount returned')
    );
    insert into notifications (id, user_id, title, body)
    values (
      p_id || '-rej', v_user, 'Withdrawal returned',
      coalesce(nullif(trim(p_note), ''), 'The amount is back in your available balance.')
    );
    return 'ok';
  end if;

  if p_action = 'approve' then
    if v_status <> 'pending' then return 'bad_status'; end if;
    update withdrawals set status = 'approved', note = coalesce(nullif(trim(p_note), ''), note), updated_at = now() where id = p_id;
    insert into notifications (id, user_id, title, body)
    values (p_id || '-ap', v_user, 'Withdrawal approved', 'Your payout is approved and queued.');
    return 'ok';
  end if;

  if p_action = 'processing' then
    if v_status not in ('pending', 'approved') then return 'bad_status'; end if;
    update withdrawals set status = 'processing', note = coalesce(nullif(trim(p_note), ''), note), updated_at = now() where id = p_id;
    insert into notifications (id, user_id, title, body)
    values (p_id || '-pr', v_user, 'Withdrawal processing', 'Your payout is being sent.');
    return 'ok';
  end if;

  if p_action = 'paid' then
    if v_status not in ('pending', 'approved', 'processing') then return 'bad_status'; end if;
    if coalesce(length(trim(p_utr)), 0) < 4 then return 'utr_required'; end if;
    update withdrawals
      set status = 'paid',
          utr = trim(p_utr),
          note = coalesce(nullif(trim(p_note), ''), note),
          updated_at = now()
    where id = p_id;
    update wallets set withdrawn_cents = withdrawn_cents + v_amount where user_id = v_user;
    insert into ledger (id, user_id, kind, amount_cents, ref_type, ref_id, note)
    values (p_id || '-paid', v_user, 'payout', v_amount, 'withdrawal', p_id, 'Paid · UTR ' || trim(p_utr));
    insert into notifications (id, user_id, title, body)
    values (p_id || '-paid', v_user, 'Withdrawal paid', 'UTR ' || trim(p_utr));
    return 'ok';
  end if;

  return 'bad_action';
end;
$fn$;

insert into tasks (
  id, category, title, description, instructions, reward_cents,
  contact_number, external_link, image_data, starts_at, deadline, active, created_by
) values
(
  'task-call-freshcart',
  'calling',
  'FreshCart delivery window',
  'Call the household and confirm which evening slot they want for tomorrow''s grocery drop.',
  E'1. Dial the number from a quiet room.\n2. Introduce yourself as Auric desk, FreshCart slot check.\n3. Offer 5–7pm or 7–9pm.\n4. Write the chosen slot and the person''s first name in the proof note.\n5. If nobody answers, try once more, then submit "no answer" with the time you called.',
  3500,
  '9845011122',
  null,
  null,
  now() - interval '1 day',
  now() + interval '21 days',
  true,
  'platform'
),
(
  'task-call-refill',
  'calling',
  'Pharmacy refill reminder',
  'A short reminder call for a standing prescription. Do not discuss medical details beyond the script name on the card.',
  E'1. Call and ask for the account name on the brief.\n2. Remind them the refill for "Daily Pressure 5mg" is ready at Lane Chemist.\n3. Ask if they will collect today or tomorrow.\n4. Submit the answer and the call time. No recording files.',
  2800,
  '9845077781',
  null,
  null,
  now() - interval '1 day',
  now() + interval '18 days',
  true,
  'platform'
),
(
  'task-app-harbor',
  'app',
  'Install Harbor Notes',
  'Install the notes app, create a free account, and capture the empty home screen.',
  E'1. Open the install link on your phone.\n2. Install Harbor Notes and finish the sign-up.\n3. Land on the home screen with your name visible.\n4. Upload that screenshot. Crop out anything unrelated.',
  4500,
  null,
  'https://example.com/harbor-notes',
  null,
  now() - interval '2 days',
  now() + interval '25 days',
  true,
  'platform'
),
(
  'task-app-metro',
  'app',
  'Metro Pass offers tab',
  'Install Metro Pass, skip the paid plan, and open the Offers tab.',
  E'1. Install from the link.\n2. Decline the paid pass.\n3. Open Offers.\n4. Screenshot the offers list, including the app header.',
  4000,
  null,
  'https://example.com/metro-pass',
  null,
  now() - interval '1 day',
  now() + interval '20 days',
  true,
  'platform'
),
(
  'task-review-cafe',
  'review',
  'Northline Cafe review',
  'Write an original review of at least 80 words on the listed maps listing. No copied lines, no star-only posts.',
  E'1. Open the listing.\n2. Write what you would actually tell a friend: seating, coffee, noise.\n3. Post it under your own name.\n4. Paste the public review URL and a screenshot that shows the review live.',
  3000,
  null,
  'https://example.com/northline-cafe',
  null,
  now() - interval '1 day',
  now() + interval '30 days',
  true,
  'platform'
),
(
  'task-review-play',
  'review',
  'Play listing for Harbor Notes',
  'A short store review after you have used the app from the install task. Original words only.',
  E'1. Open the store listing.\n2. Rate and write 40+ words about the actual screens you saw.\n3. Submit the review URL or a screenshot of the published review.',
  2500,
  null,
  'https://example.com/harbor-notes-store',
  null,
  now() - interval '1 day',
  now() + interval '30 days',
  true,
  'platform'
),
(
  'task-qr-stall',
  'qr',
  'Festival stall sheet',
  'Download the stall QR sheet, print or display it, and photograph the result. This is a print check — do not send money to the code.',
  E'1. Download the QR sheet.\n2. Print it, or open it full-screen on a phone.\n3. Photograph the sheet so the three corner markers are visible.\n4. Upload that photo. Payment testing is not part of this task.',
  2200,
  null,
  null,
  $qr$<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 36 36"><rect width="36" height="36" fill="#fffdf8"/><g fill="#17202b"><rect x="2" y="2" width="8" height="8"/><rect x="3.4" y="3.4" width="5.2" height="5.2" fill="#fffdf8"/><rect x="4.6" y="4.6" width="2.8" height="2.8"/><rect x="26" y="2" width="8" height="8"/><rect x="27.4" y="3.4" width="5.2" height="5.2" fill="#fffdf8"/><rect x="28.6" y="4.6" width="2.8" height="2.8"/><rect x="2" y="26" width="8" height="8"/><rect x="3.4" y="27.4" width="5.2" height="5.2" fill="#fffdf8"/><rect x="4.6" y="28.6" width="2.8" height="2.8"/><rect x="12" y="2" width="2" height="2"/><rect x="16" y="2" width="2" height="2"/><rect x="20" y="4" width="2" height="2"/><rect x="12" y="6" width="2" height="2"/><rect x="18" y="6" width="2" height="2"/><rect x="22" y="8" width="2" height="2"/><rect x="2" y="12" width="2" height="2"/><rect x="6" y="14" width="2" height="2"/><rect x="2" y="16" width="2" height="2"/><rect x="8" y="18" width="2" height="2"/><rect x="4" y="20" width="2" height="2"/><rect x="2" y="22" width="2" height="2"/><rect x="12" y="12" width="2" height="2"/><rect x="16" y="12" width="2" height="2"/><rect x="20" y="12" width="2" height="2"/><rect x="24" y="14" width="2" height="2"/><rect x="14" y="16" width="2" height="2"/><rect x="18" y="16" width="2" height="2"/><rect x="22" y="18" width="2" height="2"/><rect x="28" y="16" width="2" height="2"/><rect x="12" y="20" width="2" height="2"/><rect x="16" y="22" width="2" height="2"/><rect x="20" y="20" width="2" height="2"/><rect x="26" y="22" width="2" height="2"/><rect x="30" y="12" width="2" height="2"/><rect x="32" y="18" width="2" height="2"/><rect x="28" y="26" width="2" height="2"/><rect x="14" y="26" width="2" height="2"/><rect x="18" y="28" width="2" height="2"/><rect x="22" y="26" width="2" height="2"/><rect x="26" y="30" width="2" height="2"/><rect x="12" y="32" width="2" height="2"/><rect x="18" y="32" width="2" height="2"/><rect x="24" y="32" width="2" height="2"/><rect x="32" y="28" width="2" height="2"/></g></svg>$qr$,
  now() - interval '1 day',
  now() + interval '28 days',
  true,
  'platform'
)
on conflict (id) do nothing;
