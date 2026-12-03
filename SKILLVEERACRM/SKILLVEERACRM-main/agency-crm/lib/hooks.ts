'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Client, DistributionSettings, ServiceItem } from './types';
import { SERVICES, type Opt } from './constants';

export function useSupabase() {
  return useMemo(() => createClient(), []);
}

/** إعدادات التوزيع + عدد الليدز المنتظرة (تحديث كل 30 ثانية) */
export function useDistribution(pollMs = 30_000) {
  const supabase = useSupabase();
  const [settings, setSettings] = useState<DistributionSettings | null>(null);
  const [pool, setPool] = useState(0);

  const reload = useCallback(async () => {
    const [{ data: s }, { data: c }] = await Promise.all([
      supabase.from('distribution_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.rpc('pool_count'),
    ]);
    setSettings((s as DistributionSettings) ?? null);
    setPool(typeof c === 'number' ? c : 0);
  }, [supabase]);

  useEffect(() => {
    reload();
    const t = setInterval(reload, pollMs);
    return () => clearInterval(t);
  }, [reload, pollMs]);

  return { settings, pool, reload };
}

/** العملاء (الشركات اللي الليدز تابعة ليها) — لو الجدول لسه مش موجود بيرجع قائمة فاضية */
export function useClients() {
  const supabase = useSupabase();
  const [clients, setClients] = useState<Client[]>([]);

  const reload = useCallback(async () => {
    const { data, error } = await supabase.from('clients').select('*').order('name');
    setClients(error ? [] : ((data as Client[]) ?? []));
  }, [supabase]);

  useEffect(() => { reload(); }, [reload]);

  const active = useMemo(() => clients.filter((c) => c.is_active), [clients]);
  const nameOf = useCallback(
    (id: string | null | undefined) => (id ? clients.find((c) => c.id === id)?.name ?? null : null),
    [clients],
  );
  return { clients, active, nameOf, reload };
}

/** الخدمات: القائمة الجاهزة + اللي اتضاف من صفحة العملاء والخدمات */
export function useServices() {
  const supabase = useSupabase();
  const [items, setItems] = useState<ServiceItem[]>([]);

  const reload = useCallback(async () => {
    const { data, error } = await supabase.from('services').select('*').order('name');
    setItems(error ? [] : ((data as ServiceItem[]) ?? []));
  }, [supabase]);

  useEffect(() => { reload(); }, [reload]);

  const options: Opt[] = useMemo(() => {
    const extra = items
      .filter((s) => s.is_active && !SERVICES.some((o) => o.value === s.name))
      .map((s) => ({ value: s.name, ar: s.name, en: s.name }));
    return [...SERVICES, ...extra];
  }, [items]);

  return { items, options, reload };
}
