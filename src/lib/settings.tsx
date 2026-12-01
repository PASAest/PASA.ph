import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { Profile } from './types';

/** Business rules the admin can change in /admin/settings. These defaults apply until they load. */
export type AppSettings = {
  /** PASA's commission (%) taken from the tutor's pay, and from the seller's pay. */
  tutor_commission: number;
  seller_commission: number;
  /** PASA Plus members pay this much less commission (% off, e.g. 50 → 10% becomes 5%). */
  plus_discount_pct: number;
  min_tutor_rate: number;
  min_asset_price: number;
  boost_price: number;
  boost_days: number;
  plus_boosts: number;
  plus_price_1m: number;
  plus_price_3m: number;
  plus_price_6m: number;
  plus_price_12m: number;
};

export const DEFAULT_SETTINGS: AppSettings = {
  tutor_commission: 10,
  seller_commission: 5,
  plus_discount_pct: 50,
  min_tutor_rate: 150,
  min_asset_price: 75,
  boost_price: 20,
  boost_days: 3,
  plus_boosts: 10,
  plus_price_1m: 49,
  plus_price_3m: 129,
  plus_price_6m: 239,
  plus_price_12m: 449,
};

const SettingsContext = createContext<{ settings: AppSettings; reload: () => Promise<void> }>({
  settings: DEFAULT_SETTINGS,
  reload: async () => {},
});

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const fetchSettings = useCallback(
    () =>
      supabase
        .from('app_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle()
        .then(({ data }) => (data ? { ...DEFAULT_SETTINGS, ...(data as Partial<AppSettings>) } : null)),
    [],
  );
  const reload = useCallback(async () => {
    const next = await fetchSettings();
    if (next) setSettings(next);
  }, [fetchSettings]);
  useEffect(() => {
    let alive = true;
    fetchSettings().then((next) => alive && next && setSettings(next));
    return () => {
      alive = false;
    };
  }, [fetchSettings]);
  return <SettingsContext.Provider value={{ settings, reload }}>{children}</SettingsContext.Provider>;
}

export const useSettings = () => useContext(SettingsContext);

export const isPlus = (p?: Profile | null) => !!p?.plus_until && new Date(p.plus_until) > new Date();

export type Earner = 'tutor' | 'seller';

/** The base commission (%) for tutoring or for items. */
export const baseRate = (s: AppSettings, kind: Earner) => (kind === 'tutor' ? s.tutor_commission : s.seller_commission);

/** The Plus rate: the base commission less the Plus discount (10% → 5%, 5% → 2.5%). */
export const plusRate = (s: AppSettings, kind: Earner) => Math.max(0, baseRate(s, kind) * (1 - s.plus_discount_pct / 100));

/** PASA's commission rate (%) for the tutor or seller who earns the money, with the Plus discount for members. */
export const feeRate = (s: AppSettings, kind: Earner, earner?: Profile | null) => (isPlus(earner) ? plusRate(s, kind) : baseRate(s, kind));

/** The commission on `amount`, in whole pesos. It is taken out of the earner's pay; the buyer pays the listed price. */
export const serviceFee = (amount: number, s: AppSettings, kind: Earner, earner?: Profile | null) =>
  Math.round((amount * feeRate(s, kind, earner)) / 100);

/** "10%" or "2.5%" */
export const pct = (n: number) => `${Number(n.toFixed(2))}%`;

export const PLUS_PLANS = [
  { months: 1, label: '1 month', key: 'plus_price_1m' },
  { months: 3, label: '3 months', key: 'plus_price_3m' },
  { months: 6, label: '6 months', key: 'plus_price_6m' },
  { months: 12, label: '1 year', key: 'plus_price_12m' },
] as const;
