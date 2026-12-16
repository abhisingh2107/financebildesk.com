create table if not exists task_completions (
  user_id text not null references "user" ("id") on delete cascade,
  task_id text not null references tasks (id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, task_id)
);

insert into task_completions (user_id, task_id, completed_at)
select user_id, task_id, coalesce(reviewed_at, updated_at, created_at)
from submissions
where status = 'approved'
on conflict (user_id, task_id) do nothing;

update submissions
set proof_image = null
where status in ('approved', 'rejected')
and proof_image is not null;

with ranked as (
  select id,
         row_number() over (
           partition by user_id
           order by created_at desc, id desc
         ) as rn
  from submissions
  where status in ('approved', 'rejected')
)
delete from submissions s
using ranked r
where s.id = r.id and r.rn > 3;

create or replace function auric_cleanup_reviewed_submission()
returns trigger
language plpgsql
as $fn$
begin
  if new.status in ('approved', 'rejected') then
    new.proof_image := null;
  end if;

  if new.status = 'approved' then
    insert into task_completions (user_id, task_id, completed_at)
    values (new.user_id, new.task_id, coalesce(new.reviewed_at, now()))
    on conflict (user_id, task_id) do nothing;
  end if;

  return new;
end;
$fn$;

drop trigger if exists submissions_cleanup_reviewed on submissions;

create trigger submissions_cleanup_reviewed
before insert or update of status, proof_image on submissions
for each row execute function auric_cleanup_reviewed_submission();

create or replace function auric_block_duplicate_completed_task()
returns trigger
language plpgsql
as $fn$
begin
  if new.status = 'pending' and exists (
    select 1 from task_completions c
    where c.user_id = new.user_id and c.task_id = new.task_id
  ) then
    raise exception 'task_already_completed';
  end if;

  return new;
end;
$fn$;

drop trigger if exists submissions_no_duplicate_completed_task on submissions;

create trigger submissions_no_duplicate_completed_task
before insert or update of status, user_id, task_id on submissions
for each row execute function auric_block_duplicate_completed_task();

create or replace function auric_trim_submission_history()
returns trigger
language plpgsql
as $fn$
begin
  if new.status in ('approved', 'rejected') then
    delete from submissions s
    where s.user_id = new.user_id
      and s.status in ('approved', 'rejected')
      and s.id in (
        select old_rows.id
        from submissions old_rows
        where old_rows.user_id = new.user_id
          and old_rows.status in ('approved', 'rejected')
        order by old_rows.created_at desc, old_rows.id desc
        offset 3
      );
  end if;

  return new;
end;
$fn$;

drop trigger if exists submissions_trim_history on submissions;

create trigger submissions_trim_history
after insert or update of status on submissions
for each row execute function auric_trim_submission_history();
