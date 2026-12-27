-- Rename leftover Nexora / Ouric copy to Auric without touching balances.
update platform_settings
set site_name = 'Auric'
where lower(site_name) in ('nexora', 'ouric');

update platform_settings
set deposit_payee = 'Auric'
where lower(deposit_payee) in ('nexora', 'ouric');

update platform_settings
set support_telegram = '@Auric_Admin'
where support_telegram in ('@Nexora_Admin', '@Ouric_Admin');

update site_rules
set body = replace(replace(body, 'Nexora', 'Auric'), 'Ouric', 'Auric')
where body like '%Nexora%' or body like '%Ouric%';
