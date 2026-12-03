'use client';

import { useState } from 'react';
import { Briefcase, Plus, Tags, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/components/AppContext';
import { NoAccess, Toggle } from '@/components/ui';
import { useClients, useServices, useSupabase } from '@/lib/hooks';
import { can } from '@/lib/perms';
import { SERVICES } from '@/lib/constants';
import { useI18n } from '@/lib/i18n';

/** العملاء والخدمات — الأدمن والمدير يضيفوا ويعدّلوا */
export default function ClientsPage() {
  const { profile } = useApp();
  const supabase = useSupabase();
  const { tr, L } = useI18n();
  const { clients, reload: reloadClients } = useClients();
  const { items: services, reload: reloadServices } = useServices();
  const [clientName, setClientName] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [busy, setBusy] = useState(false);

  if (!can(profile, 'manage_distribution')) return <NoAccess />;

  const dupMsg = tr('الاسم ده موجود قبل كده', 'This name already exists');
  const missingMsg = tr('شغّل ملف migration-v11.sql في Supabase الأول', 'Run migration-v11.sql in Supabase first');
  const fail = (e: { code?: string; message: string }) =>
    toast.error(e.code === '23505' ? dupMsg : /relation|schema cache|does not exist/i.test(e.message) ? missingMsg : e.message);

  async function addClient(e: React.FormEvent) {
    e.preventDefault();
    const name = clientName.trim();
    if (!name || busy) return;
    setBusy(true);
    const { error } = await supabase.from('clients').insert({ name });
    setBusy(false);
    if (error) return fail(error);
    setClientName('');
    toast.success(tr('تمت إضافة العميل', 'Client added'));
    reloadClients();
  }

  async function addService(e: React.FormEvent) {
    e.preventDefault();
    const name = serviceName.trim();
    if (!name || busy) return;
    if (SERVICES.some((s) => s.value.toLowerCase() === name.toLowerCase())) return toast.error(dupMsg);
    setBusy(true);
    const { error } = await supabase.from('services').insert({ name });
    setBusy(false);
    if (error) return fail(error);
    setServiceName('');
    toast.success(tr('تمت إضافة الخدمة', 'Service added'));
    reloadServices();
  }

  async function toggle(table: 'clients' | 'services', id: string, is_active: boolean) {
    const { error } = await supabase.from(table).update({ is_active }).eq('id', id);
    if (error) return fail(error);
    if (table === 'clients') reloadClients(); else reloadServices();
  }

  async function rename(table: 'clients' | 'services', id: string, old: string) {
    const name = window.prompt(tr('الاسم الجديد', 'New name'), old)?.trim();
    if (!name || name === old) return;
    const { error } = await supabase.from(table).update({ name }).eq('id', id);
    if (error) return fail(error);
    if (table === 'services') {
      // الليدز اللي مسجّلة بالاسم القديم تتحدّث للاسم الجديد
      await supabase.from('leads').update({ service: name }).eq('service', old);
      reloadServices();
    } else reloadClients();
  }

  async function remove(table: 'clients' | 'services', id: string, name: string) {
    const msg = table === 'clients'
      ? tr(`مسح العميل "${name}"؟ الليدز هتفضل موجودة لكن من غير عميل.`, `Delete client "${name}"? Its leads stay but lose the client.`)
      : tr(`مسح الخدمة "${name}" من القائمة؟ الليدز اللي عليها هتفضل زي ما هي.`, `Remove service "${name}" from the list? Existing leads keep it.`);
    if (!window.confirm(msg)) return;
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) return fail(error);
    if (table === 'clients') reloadClients(); else reloadServices();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">{tr('العملاء والخدمات', 'Clients & services')}</h1>
        <p className="text-sm text-slate-500">
          {tr('ضيف العملاء اللي بتشتغل سيلز ليهم، وبعدها اربط كل ليد بعميله من الإضافة أو الاستيراد أو الويب هوك.', 'Add the clients you do sales for, then tag each lead with its client.')}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card space-y-3 p-4">
          <h2 className="flex items-center gap-2 font-bold"><Briefcase size={18} /> {tr('العملاء', 'Clients')}</h2>
          <form onSubmit={addClient} className="flex gap-2">
            <input className="input" placeholder={tr('اسم العميل / الشركة', 'Client / company name')} value={clientName} onChange={(e) => setClientName(e.target.value)} />
            <button className="btn-primary" disabled={busy || !clientName.trim()}><Plus size={16} /> {tr('إضافة', 'Add')}</button>
          </form>
          {clients.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">{tr('لسه مفيش عملاء', 'No clients yet')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {clients.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                  <button className={`text-start font-semibold hover:text-indigo-600 ${c.is_active ? '' : 'text-slate-400 line-through'}`} onClick={() => rename('clients', c.id, c.name)} title={tr('اضغط لتعديل الاسم', 'Click to rename')}>
                    {c.name}
                  </button>
                  <div className="flex items-center gap-3">
                    <Toggle checked={c.is_active} onChange={(v) => toggle('clients', c.id, v)} label={tr('نشط', 'Active')} />
                    <button className="btn-ghost p-1.5 text-rose-500" onClick={() => remove('clients', c.id, c.name)} aria-label={tr('مسح', 'Delete')}><Trash2 size={16} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card space-y-3 p-4">
          <h2 className="flex items-center gap-2 font-bold"><Tags size={18} /> {tr('الخدمات', 'Services')}</h2>
          <form onSubmit={addService} className="flex gap-2">
            <input className="input" placeholder={tr('اسم الخدمة', 'Service name')} value={serviceName} onChange={(e) => setServiceName(e.target.value)} />
            <button className="btn-primary" disabled={busy || !serviceName.trim()}><Plus size={16} /> {tr('إضافة', 'Add')}</button>
          </form>
          {services.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {services.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                  <button className={`text-start font-semibold hover:text-indigo-600 ${s.is_active ? '' : 'text-slate-400 line-through'}`} onClick={() => rename('services', s.id, s.name)} title={tr('اضغط لتعديل الاسم', 'Click to rename')}>
                    {s.name}
                  </button>
                  <div className="flex items-center gap-3">
                    <Toggle checked={s.is_active} onChange={(v) => toggle('services', s.id, v)} label={tr('نشط', 'Active')} />
                    <button className="btn-ghost p-1.5 text-rose-500" onClick={() => remove('services', s.id, s.name)} aria-label={tr('مسح', 'Delete')}><Trash2 size={16} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-500">{tr('خدمات جاهزة في السيستم', 'Built-in services')}</div>
            <div className="flex flex-wrap gap-1.5">
              {SERVICES.map((s) => <span key={s.value} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{L(s)}</span>)}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
