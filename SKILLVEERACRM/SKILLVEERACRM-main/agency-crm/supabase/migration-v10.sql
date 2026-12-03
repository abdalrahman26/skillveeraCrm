-- =====================================================================
--  Agency CRM — Update v10: الرقم موجود قبل كده → «عرض الليد» أو «طلب أكسيس»
--
--  • لما حد يكتب رقم موجود: السيستم يقوله الليد مع مين
--      - الأدمن/مدير المبيعات (أو اللي الليد معاه) → زرار «عرض الليد»
--      - السيلز اللي ملوش أكسيس → زرار «طلب أكسيس»
--  • الطلب يوصل إشعار للأدمن ومديرين المبيعات، وهما يقبلوا:
--      - «يشوفه»: يشوف الليد ويكتب تعليقات، والليد يفضل مع صاحبه
--      - «حوّله ليه»: الليد يتحول للي طلب
--    أو يرفضوا — وفي الحالتين اللي طلب بيوصله إشعار
--
--  محتاج v8 يكون اتشغّل قبله. آمن على الداتا، وآمن لو اتشغّل أكتر من مرة
-- =====================================================================

-- ناس اتدالهم أكسيس يشوفوا ليد مش معاهم
create table if not exists public.lead_shares (
  lead_id uuid not null references public.leads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (lead_id, user_id)
);
create index if not exists lead_shares_user_idx on public.lead_shares(user_id);

create table if not exists public.lead_access_requests (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  note text,
  status text not null default 'pending',   -- pending | approved | rejected
  mode text,                                 -- view | transfer (لما يتقبل)
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists lead_access_pending_uniq
  on public.lead_access_requests(lead_id, requester_id) where status = 'pending';
create index if not exists lead_access_status_idx on public.lead_access_requests(status, created_at desc);

alter table public.lead_shares enable row level security;
alter table public.lead_access_requests enable row level security;

drop policy if exists lead_shares_select on public.lead_shares;
create policy lead_shares_select on public.lead_shares for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_perm('edit_all')));

drop policy if exists lead_shares_delete on public.lead_shares;
create policy lead_shares_delete on public.lead_shares for delete to authenticated
  using ((select public.has_perm('edit_all')));

-- الطلبات: صاحب الطلب يشوف طلباته، والأدمن/المدير يشوفوا الكل (الإضافة والقرار من الدوال تحت بس)
drop policy if exists access_requests_select on public.lead_access_requests;
create policy access_requests_select on public.lead_access_requests for select to authenticated
  using (requester_id = (select auth.uid()) or (select public.has_perm('edit_all')));

grant select, delete on public.lead_shares to authenticated;
grant select on public.lead_access_requests to authenticated;

-- الليدز: نفس قاعدة v8 + الليدز اللي اتدالك أكسيس عليها
drop policy if exists leads_select on public.leads;
create policy leads_select on public.leads for select to authenticated
  using (
    (select public.has_perm('view_all'))
    or assigned_to = (select auth.uid())
    or (created_by = (select auth.uid()) and import_batch_id is not null
        and public.is_my_running_import(import_batch_id))
    or exists (select 1 from public.lead_shares s
                where s.lead_id = leads.id and s.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------
-- الرقم ده موجود؟ ومع مين؟ وأنا أقدر أشوفه؟
-- ---------------------------------------------------------------------
create or replace function public.find_lead_by_phone(p_phone text)
returns table(lead_id uuid, full_name text, owner_name text, status text, access text)
language plpgsql stable security definer set search_path = public as $$
declare
  v public.leads%rowtype;
  me uuid := auth.uid();
  a text;
begin
  if me is null or public.normalize_phone(p_phone) is null then return; end if;
  select * into v from public.leads where phone_normalized = public.normalize_phone(p_phone) limit 1;
  if not found then return; end if;

  if public.has_perm('view_all') or v.assigned_to = me
     or exists (select 1 from public.lead_shares s where s.lead_id = v.id and s.user_id = me) then
    a := 'view';
  elsif exists (select 1 from public.lead_access_requests r
                 where r.lead_id = v.id and r.requester_id = me and r.status = 'pending') then
    a := 'pending';
  else
    a := 'none';
  end if;

  return query select v.id,
    case when a = 'view' then v.full_name else null end,   -- اسم العميل يظهر بس للي عنده أكسيس
    (select p.full_name from public.profiles p where p.id = v.assigned_to),
    case when a = 'view' then v.status else null end,
    a;
end $$;

-- ---------------------------------------------------------------------
-- طلب أكسيس
-- ---------------------------------------------------------------------
create or replace function public.request_lead_access(p_lead uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_req uuid;
  v_me text;
  v_owner text;
  v_lead text;
begin
  if me is null then raise exception 'سجّل دخول الأول'; end if;
  if not exists (select 1 from public.leads where id = p_lead) then raise exception 'الليد مش موجود'; end if;
  if public.has_perm('view_all') or exists (select 1 from public.leads where id = p_lead and assigned_to = me)
     or exists (select 1 from public.lead_shares where lead_id = p_lead and user_id = me) then
    raise exception 'إنت عندك أكسيس على الليد ده بالفعل';
  end if;

  select id into v_req from public.lead_access_requests
   where lead_id = p_lead and requester_id = me and status = 'pending';
  if v_req is not null then return v_req; end if;   -- طلبه موجود بالفعل

  insert into public.lead_access_requests (lead_id, requester_id, note)
  values (p_lead, me, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_req;

  select full_name into v_me from public.profiles where id = me;
  select l.full_name, p.full_name into v_lead, v_owner
    from public.leads l left join public.profiles p on p.id = l.assigned_to where l.id = p_lead;

  insert into public.notifications (user_id, type, title, body, lead_id, data)
  select pr.id, 'access_request',
         '🔑 ' || coalesce(v_me, '') || ' طالب أكسيس على: ' || coalesce(v_lead, ''),
         coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'الليد مع: ' || coalesce(v_owner, 'مش موزّع')),
         p_lead,
         jsonb_build_object('request_id', v_req, 'by', coalesce(v_me, ''), 'lead', coalesce(v_lead, ''), 'owner', coalesce(v_owner, ''))
    from public.profiles pr
   where pr.is_active and pr.role in ('admin', 'manager') and pr.id <> me;

  return v_req;
end $$;

-- ---------------------------------------------------------------------
-- قرار الأدمن/المدير: p_mode = 'view' (يشوفه) | 'transfer' (حوّله ليه) | 'reject'
-- ---------------------------------------------------------------------
create or replace function public.decide_access_request(p_request uuid, p_mode text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.lead_access_requests%rowtype;
  v_lead text;
begin
  if not public.has_perm('edit_all') then raise exception 'القرار ده للأدمن ومديرين المبيعات بس'; end if;
  if p_mode not in ('view', 'transfer', 'reject') then raise exception 'اختيار غلط'; end if;
  select * into r from public.lead_access_requests where id = p_request for update;
  if not found then raise exception 'الطلب مش موجود'; end if;
  if r.status <> 'pending' then raise exception 'الطلب ده اتاخد فيه قرار قبل كده'; end if;

  select full_name into v_lead from public.leads where id = r.lead_id;

  if p_mode = 'view' then
    insert into public.lead_shares (lead_id, user_id, granted_by)
    values (r.lead_id, r.requester_id, auth.uid()) on conflict do nothing;
  elsif p_mode = 'transfer' then
    update public.leads set assigned_to = r.requester_id, in_pool = false where id = r.lead_id;
  end if;

  update public.lead_access_requests
     set status = case when p_mode = 'reject' then 'rejected' else 'approved' end,
         mode = case when p_mode = 'reject' then null else p_mode end,
         decided_by = auth.uid(), decided_at = now()
   where id = p_request;

  insert into public.notifications (user_id, type, title, body, lead_id, data)
  values (r.requester_id, 'access_result',
          case p_mode when 'view' then '✅ اتقبل طلبك — تقدر تشوف: '
                      when 'transfer' then '✅ اتقبل طلبك — اتحولك: '
                      else '❌ اترفض طلب الأكسيس على: ' end || coalesce(v_lead, ''),
          null,
          case when p_mode = 'reject' then null else r.lead_id end,
          jsonb_build_object('mode', p_mode, 'lead', coalesce(v_lead, '')));

  -- الإشعار عند باقي المديرين يتعلّم إنه اتقرأ
  update public.notifications set read = true
   where type = 'access_request' and data->>'request_id' = p_request::text;
end $$;

-- شيل أكسيس «يشوفه» من حد (للأدمن/المدير)
create or replace function public.revoke_lead_share(p_lead uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('edit_all') then raise exception 'للأدمن ومديرين المبيعات بس'; end if;
  delete from public.lead_shares where lead_id = p_lead and user_id = p_user;
end $$;

revoke execute on function public.find_lead_by_phone(text) from public, anon;
revoke execute on function public.request_lead_access(uuid, text) from public, anon;
revoke execute on function public.decide_access_request(uuid, text) from public, anon;
revoke execute on function public.revoke_lead_share(uuid, uuid) from public, anon;
grant execute on function public.find_lead_by_phone(text) to authenticated;
grant execute on function public.request_lead_access(uuid, text) to authenticated;
grant execute on function public.decide_access_request(uuid, text) to authenticated;
grant execute on function public.revoke_lead_share(uuid, uuid) to authenticated;

select 'تمام ✅ — طلبات الأكسيس جاهزة' as "النتيجة";
