-- Owner can store up to five deposit UPIs and five QR images.
-- Users rotate through them with Refresh. Existing single columns stay as the first slot.
alter table platform_settings add column if not exists deposit_upis jsonb not null default '[]'::jsonb;
alter table platform_settings add column if not exists deposit_qrs jsonb not null default '[]'::jsonb;
alter table deposits add column if not exists paid_upi text;

update platform_settings
set deposit_upis = jsonb_build_array(deposit_upi)
where id = 1
  and deposit_upi is not null
  and deposit_upi <> ''
  and (deposit_upis is null or deposit_upis = '[]'::jsonb);

update platform_settings
set deposit_qrs = jsonb_build_array(deposit_qr)
where id = 1
  and deposit_qr is not null
  and deposit_qr <> ''
  and (deposit_qrs is null or deposit_qrs = '[]'::jsonb);
