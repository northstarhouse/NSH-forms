-- A short, readable address for a form: https://.../womens-history-month
alter table public.nsh_forms add column if not exists slug text;
create unique index if not exists nsh_forms_slug_key on public.nsh_forms (lower(slug)) where slug is not null;
update public.nsh_forms set slug = 'womens-history-month' where id = '7bad29bb-eb90-495d-b4fd-9ebc0f3f34ff' and slug is null;
