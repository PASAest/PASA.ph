import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AdminPage } from '@/components/admin/AdminShell';
import { Button, Card, Field, Text } from '@/components/ui';
import { notify } from '@/lib/actions';
import { useSettings, type AppSettings } from '@/lib/settings';
import { supabase } from '@/lib/supabase';
import { space } from '@/theme';

type Key = keyof AppSettings;
const GROUPS: { title: string; note: (f: Record<Key, string>) => string; fields: { key: Key; label: string; suffix: string }[] }[] = [
  {
    title: 'Commission and pricing',
    note: () =>
      'The commission is taken out of the tutor’s or seller’s pay; the student or buyer pays the listed price. Tutors set their own rate and sellers their own price, but not below the minimum.',
    fields: [
      { key: 'tutor_commission', label: 'Tutor’s commission', suffix: '%' },
      { key: 'seller_commission', label: 'Seller’s commission', suffix: '%' },
      { key: 'min_tutor_rate', label: 'Minimum tutor rate', suffix: '₱ / hour' },
      { key: 'min_asset_price', label: 'Minimum asset price', suffix: '₱' },
    ],
  },
  {
    title: 'PASA Plus',
    note: (f) => `Members enjoy ${f.plus_discount_pct || 0}% off commission fees and boosted listings to increase their visibility.`,
    fields: [
      { key: 'plus_discount_pct', label: 'Commission discount', suffix: 'in percentage' },
      { key: 'plus_boosts', label: 'Boosts per month', suffix: 'boosts' },
      { key: 'boost_days', label: 'Each boost lasts', suffix: 'days' },
      { key: 'plus_price_1m', label: '1 month', suffix: '₱' },
      { key: 'plus_price_3m', label: '3 months', suffix: '₱' },
      { key: 'plus_price_6m', label: '6 months', suffix: '₱' },
      { key: 'plus_price_12m', label: '1 year', suffix: '₱' },
    ],
  },
];

// /admin/settings · Business rules the app reads at startup
export default function AdminSettings() {
  const { settings, reload } = useSettings();
  const [form, setForm] = useState<Record<Key, string>>(() => toForm(settings));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    reload();
  }, [reload]);

  const save = async () => {
    const values: Partial<AppSettings> = {};
    for (const f of GROUPS.flatMap((g) => g.fields)) {
      const n = Number(form[f.key]);
      if (form[f.key] === '' || Number.isNaN(n) || n < 0) return notify('Check the numbers', `"${f.label}" must be 0 or more.`);
      values[f.key] = n;
    }
    if ((values.tutor_commission ?? 0) > 50 || (values.seller_commission ?? 0) > 50) return notify('Commission looks too high', 'Use 50% or less.');
    if ((values.plus_discount_pct ?? 0) > 100) return notify('Check the Plus discount', 'Use 100% or less.');
    setSaving(true);
    const { error } = await supabase.from('app_settings').update({ ...values, updated_at: new Date().toISOString() }).eq('id', 1);
    setSaving(false);
    if (error) return notify('Could not save', error.message);
    await reload();
    notify('Saved', 'New prices apply to new bookings, orders and subscriptions.');
  };

  return (
    <AdminPage title="Settings" subtitle="Prices and fees used across the app." actions={<Button title="Save changes" small onPress={save} loading={saving} />}>
      {GROUPS.map((g) => (
        <Card key={g.title} style={{ gap: space(3) }}>
          <Text variant="title">{g.title}</Text>
          <Text variant="muted">{g.note(form)}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(3) }}>
            {g.fields.map((f) => (
              <View key={f.key} style={{ flexBasis: 220, flexGrow: 1 }}>
                <Field
                  label={`${f.label} (${f.suffix})`}
                  value={form[f.key]}
                  onChangeText={(v) => setForm((cur) => ({ ...cur, [f.key]: v.replace(/[^\d.]/g, '') }))}
                  keyboardType="decimal-pad"
                />
              </View>
            ))}
          </View>
        </Card>
      ))}
    </AdminPage>
  );
}

function toForm(s: AppSettings) {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, String(v)])) as Record<Key, string>;
}
