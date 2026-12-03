-- =====================================================================
--  SkillVeera CRM — Update v11: العملاء (Clients) + الخدمات (Services)
--  آمن على الداتا الحالية — بيضيف بس، مبيمسحش حاجة. ينفع يتشغل أكتر من مرة.
--  شغّله من: Supabase > SQL Editor > New query > Run
-- =====================================================================

-- العملاء (الشركات اللي بنشتغل سيلز ليها)
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists clients_name_unique on public.clients (lower(name));

-- الخدمات (بتتضاف على القائمة الجاهزة اللي في السيستم)
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists services_name_unique on public.services (lower(name));

-- ربط الليد بالعميل (اختياري)
alter table public.leads add column if not exists client_id uuid references public.clients(id) on delete set null;
create index if not exists leads_client_idx on public.leads(client_id);

-- الصلاحيات: الكل يشوف — الأدمن والمدير بس يضيفوا ويعدّلوا ويمسحوا
alter table public.clients enable row level security;
alter table public.services enable row level security;

drop policy if exists clients_select on public.clients;
create policy clients_select on public.clients for select to authenticated using (true);
drop policy if exists clients_insert on public.clients;
create policy clients_insert on public.clients for insert to authenticated
  with check ((select public.has_perm('manage_distribution')));
drop policy if exists clients_update on public.clients;
create policy clients_update on public.clients for update to authenticated
  using ((select public.has_perm('manage_distribution')))
  with check ((select public.has_perm('manage_distribution')));
drop policy if exists clients_delete on public.clients;
create policy clients_delete on public.clients for delete to authenticated
  using ((select public.has_perm('manage_distribution')));

drop policy if exists services_select on public.services;
create policy services_select on public.services for select to authenticated using (true);
drop policy if exists services_insert on public.services;
create policy services_insert on public.services for insert to authenticated
  with check ((select public.has_perm('manage_distribution')));
drop policy if exists services_update on public.services;
create policy services_update on public.services for update to authenticated
  using ((select public.has_perm('manage_distribution')))
  with check ((select public.has_perm('manage_distribution')));
drop policy if exists services_delete on public.services;
create policy services_delete on public.services for delete to authenticated
  using ((select public.has_perm('manage_distribution')));
