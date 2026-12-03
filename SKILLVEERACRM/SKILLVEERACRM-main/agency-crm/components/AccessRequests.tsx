'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Eye, KeyRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from './AppContext';
import { useSupabase } from '@/lib/hooks';
import { can } from '@/lib/perms';
import { fromNow } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

type Req = {
  id: string; lead_id: string; requester_id: string; note: string | null; created_at: string;
  lead: { full_name: string; assigned_to: string | null } | null;
};
type Share = { user_id: string };
const EVT = 'crm-access-changed';
const changedEverywhere = () => window.dispatchEvent(new Event(EVT));

/**
 * طلبات الأكسيس (للأدمن ومديرين المبيعات):
 *  - في الرئيسية: كل الطلبات المستنية
 *  - جوه العميل (leadId): طلبات العميل ده + مين واخد أكسيس عرض عليه
 */
export default function AccessRequests({ leadId, onChanged }: { leadId?: string; onChanged?: () => void }) {
  const { profile, team, openLead } = useApp();
  const supabase = useSupabase();
  const { tr } = useI18n();
  const allowed = can(profile, 'edit_all');
  const [reqs, setReqs] = useState<Req[]>([]);
  const [shares, setShares] = useState<Share[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!allowed) return;
    let q = supabase.from('lead_access_requests')
      .select('id, lead_id, requester_id, note, created_at, lead:leads(full_name, assigned_to)')
      .eq('status', 'pending').order('created_at').limit(50);
    if (leadId) q = q.eq('lead_id', leadId);
    const [r, s] = await Promise.all([
      q,
      leadId ? supabase.from('lead_shares').select('user_id').eq('lead_id', leadId) : Promise.resolve({ data: [] }),
    ]);
    setReqs((r.data as unknown as Req[]) ?? []);
    setShares((s.data as Share[]) ?? []);
  }, [supabase, allowed, leadId]);

  useEffect(() => {
    load();
    // أي قرار في مكان تاني (النافذة أو الرئيسية) يحدّث هنا كمان
    window.addEventListener(EVT, load);
    const t = leadId ? null : setInterval(load, 60_000);
    return () => { window.removeEventListener(EVT, load); if (t) clearInterval(t); };
  }, [load, leadId]);

  if (!allowed || (reqs.length === 0 && shares.length === 0)) return null;
  const nameOf = (id: string | null | undefined) => team.find((u) => u.id === id)?.full_name ?? '—';

  async function decide(r: Req, mode: 'view' | 'transfer' | 'reject') {
    if (busy) return;
    setBusy(r.id);
    const { error } = await supabase.rpc('decide_access_request', { p_request: r.id, p_mode: mode });
    setBusy(null);
    if (error) return toast.error(error.message);
    const who = nameOf(r.requester_id);
    toast.success(mode === 'view' ? tr(`${who} بقى يشوف الليد ✅`, `${who} can now view the lead ✅`)
      : mode === 'transfer' ? tr(`الليد اتحوّل لـ ${who} ✅`, `Lead transferred to ${who} ✅`)
        : tr('اترفض الطلب', 'Request rejected'));
    changedEverywhere();
    onChanged?.();
  }

  async function revoke(userId: string) {
    if (!leadId || busy) return;
    setBusy(userId);
    const { error } = await supabase.rpc('revoke_lead_share', { p_lead: leadId, p_user: userId });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(tr('اتشال الأكسيس', 'Access removed'));
    changedEverywhere();
    onChanged?.();
  }

  return (
    <div className={leadId ? 'space-y-2' : 'card overflow-hidden border-amber-200'}>
      {!leadId && (
        <div className="flex items-center gap-2.5 bg-gradient-to-l from-amber-500 to-orange-500 px-4 py-3 text-white rtl:bg-gradient-to-r">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/20"><KeyRound size={18} /></span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-bold">{tr(`طلبات أكسيس (${reqs.length})`, `Access requests (${reqs.length})`)}</div>
            <div className="truncate text-xs opacity-90">{tr('سيلز لقى رقم موجود عند حد تاني وطالب يشوفه', 'A rep found an existing number and asks to see it')}</div>
          </div>
        </div>
      )}
      <div className={leadId ? 'space-y-2' : 'divide-y divide-amber-100 bg-amber-50/30 px-4'}>
        {reqs.map((r) => (
          <div key={r.id} className={`flex flex-wrap items-center gap-2 py-2.5 ${leadId ? 'rounded-xl border border-amber-200 bg-amber-50 px-3' : ''}`}>
            <KeyRound size={16} className="shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1 text-sm">
              <div className="truncate">
                <b>{nameOf(r.requester_id)}</b> {tr('طالب أكسيس على', 'asks for access to')}{' '}
                {leadId ? <b>{tr('العميل ده', 'this client')}</b>
                  : <button className="font-bold text-indigo-700 hover:underline" onClick={() => openLead(r.lead_id, load)}>{r.lead?.full_name ?? '—'}</button>}
              </div>
              <div className="truncate text-[11px] text-slate-500">
                {[`${tr('الليد مع', 'Owner')}: ${r.lead?.assigned_to ? nameOf(r.lead.assigned_to) : tr('مش متوزّع', 'unassigned')}`, r.note, fromNow(r.created_at)].filter(Boolean).join(' · ')}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-1.5">
              <button className="btn-success btn-sm" disabled={busy === r.id} onClick={() => decide(r, 'view')}
                title={tr('يشوف الليد ويكتب تعليقات — والليد يفضل مع صاحبه', 'Can view and comment — the lead stays with its owner')}>
                <Eye size={14} /> {tr('يشوفه', 'Let view')}
              </button>
              <button className="btn-secondary btn-sm" disabled={busy === r.id} onClick={() => decide(r, 'transfer')}
                title={tr('الليد يتحوّل له', 'Transfer the lead to them')}>
                <ArrowLeftRight size={14} /> {tr('حوّله ليه', 'Transfer')}
              </button>
              <button className="btn-ghost btn-sm text-rose-600" disabled={busy === r.id} onClick={() => decide(r, 'reject')}>
                <X size={14} /> {tr('رفض', 'Reject')}
              </button>
            </div>
          </div>
        ))}
      </div>
      {leadId && shares.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          <Eye size={13} /> {tr('عندهم أكسيس عرض:', 'View access:')}
          {shares.map((s) => (
            <span key={s.user_id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              {nameOf(s.user_id)}
              <button className="text-slate-400 hover:text-rose-600" disabled={busy === s.user_id} onClick={() => revoke(s.user_id)} title={tr('شيل الأكسيس', 'Remove access')}><X size={12} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
