'use client';

import { useEffect, useState } from 'react';
import { Eye, Hourglass, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from './AppContext';
import { StageBadge } from './ui';
import { useSupabase } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';

export type ExistingLead = { lead_id: string; full_name: string | null; owner_name: string | null; status: string | null; access: 'view' | 'pending' | 'none' };

const digits = (s: string) => s
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
  .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
  .replace(/\D/g, '');

/**
 * لو الرقم موجود قبل كده: بيقول الليد مع مين
 *  - عندك أكسيس (أدمن/مدير/صاحب الليد) → «عرض الليد»
 *  - ملكش → «طلب أكسيس» (بيوصل للأدمن ومديرين المبيعات)
 */
export default function PhoneExists({
  phone, onFound, onOpen,
}: { phone: string; onFound?: (x: ExistingLead | null) => void; onOpen?: () => void }) {
  const supabase = useSupabase();
  const { openLead } = useApp();
  const { tr } = useI18n();
  const [hit, setHit] = useState<ExistingLead | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = digits(phone);
    if (d.length < 8) { setHit(null); onFound?.(null); return; }
    let alive = true;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('find_lead_by_phone', { p_phone: phone });
      if (!alive) return;
      const x = error ? null : ((data as ExistingLead[] | null)?.[0] ?? null);
      setHit(x);
      onFound?.(x);
    }, 350);
    return () => { alive = false; clearTimeout(t); };
  }, [phone, supabase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hit) return null;

  async function request() {
    if (busy || !hit) return;
    setBusy(true);
    const { error } = await supabase.rpc('request_lead_access', { p_lead: hit.lead_id, p_note: note.trim() || null });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(tr('اتبعت طلبك للأدمن ✅ — هيوصلك إشعار أول ما يرد', 'Request sent ✅ — you’ll be notified when it’s answered'));
    const next = { ...hit, access: 'pending' as const };
    setHit(next);
    onFound?.(next);
  }

  const owner = hit.owner_name ?? tr('مش متوزّع على حد', 'not assigned to anyone');

  return (
    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
      <div className="font-bold text-amber-900">{tr('⚠️ الرقم ده موجود قبل كده في السيستم', '⚠️ This number already exists')}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-amber-800">
        {hit.full_name && <><b>{hit.full_name}</b>{hit.status && <StageBadge status={hit.status} />}<span>·</span></>}
        <span>{tr('مع:', 'Owner:')} <b>{owner}</b></span>
      </div>

      {hit.access === 'view' && (
        <button type="button" className="btn-primary btn-sm mt-2.5" onClick={() => { onOpen?.(); openLead(hit.lead_id); }}>
          <Eye size={14} /> {tr('عرض الليد', 'View lead')}
        </button>
      )}

      {hit.access === 'none' && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <input className="input h-9 min-w-0 flex-1 bg-white text-xs" placeholder={tr('سبب الطلب (اختياري) — مثلاً: العميل كلمني', 'Reason (optional) — e.g. the client called me')}
            value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={request}>
            <KeyRound size={14} /> {tr('طلب أكسيس', 'Request access')}
          </button>
        </div>
      )}

      {hit.access === 'pending' && (
        <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
          <Hourglass size={14} /> {tr('طلبك مستني موافقة الأدمن — هيوصلك إشعار أول ما يرد', 'Your request is waiting for an admin — you’ll get a notification')}
        </div>
      )}
    </div>
  );
}
