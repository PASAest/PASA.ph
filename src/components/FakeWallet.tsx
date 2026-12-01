import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { peso } from '@/lib/format';
import { colors, font, radius, space, themed } from '@/theme';
import { Button, DemoBanner, Text } from './ui';

export type PayMethod = 'gcash' | 'maya' | 'qrph';

export const METHODS: Record<PayMethod, { label: string; color: string; icon: 'wallet' | 'card' | 'qr-code' }> = {
  gcash: { label: 'GCash', color: '#007DFE', icon: 'wallet' },
  maya: { label: 'Maya', color: '#00B464', icon: 'card' },
  qrph: { label: 'QR Ph', color: '#6D4AFF', icon: 'qr-code' },
};

/** Label for any payment or withdrawal row, including the removed Online Banking and cash options. */
export const methodLabel = (m: string) =>
  METHODS[m as PayMethod]?.label ?? (m === 'online_banking' ? 'Online Banking' : 'Cash');

/**
 * Simulated e-wallet checkout. Accepts any 4 digits as the PIN. No real money moves.
 * Calls onPaid once the fake "processing" step finishes; onPaid does the database work.
 */
export function FakeWallet({
  visible,
  method,
  amount,
  onPaid,
  onClose,
}: {
  visible: boolean;
  method: PayMethod;
  amount: number;
  onPaid: () => Promise<string | null>;
  onClose: (success: boolean) => void;
}) {
  // Mounted fresh for each payment, so state starts clean every time.
  const [step, setStep] = useState<'qr' | 'pin' | 'processing' | 'done'>(method === 'qrph' ? 'qr' : 'pin');
  const [pin, setPin] = useState('');
  const [ref, setRef] = useState<string | null>(null);
  const m = METHODS[method];

  useEffect(() => {
    if (step !== 'processing' || !visible) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await onPaid();
      if (cancelled) return;
      if (r) {
        setRef(r);
        setStep('done');
      } else onClose(false);
    }, 1400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, visible]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => step !== 'processing' && onClose(step === 'done')}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={[styles.brand, { backgroundColor: m.color }]}>
            <Ionicons name={m.icon} size={22} color={colors.white} />
            <Text style={{ fontFamily: font.black, color: colors.white, fontSize: 18 }}>{m.label}</Text>
          </View>
          <View style={{ padding: space(5), gap: space(4) }}>
            <DemoBanner />
            {step === 'qr' && (
              <>
                <Text style={{ textAlign: 'center' }} variant="muted">
                  Pay PASA
                </Text>
                <Text style={{ textAlign: 'center', fontFamily: font.black, fontSize: 32 }}>{peso(amount)}</Text>
                <FakeQr seed={amount} />
                <Text variant="muted" style={{ textAlign: 'center' }}>
                  Scan with any bank or e-wallet app that supports QR Ph, then tap the button below.
                </Text>
                <Button title="I've paid" onPress={() => setStep('processing')} style={{ backgroundColor: m.color, borderColor: m.color }} />
                <Pressable onPress={() => onClose(false)}>
                  <Text style={{ textAlign: 'center', color: colors.muted }}>Cancel</Text>
                </Pressable>
              </>
            )}
            {step === 'pin' && (
              <>
                <Text style={{ textAlign: 'center' }} variant="muted">
                  Pay PASA
                </Text>
                <Text style={{ textAlign: 'center', fontFamily: font.black, fontSize: 32 }}>{peso(amount)}</Text>
                <Text variant="label" style={{ textAlign: 'center' }}>
                  Enter any 4-digit demo PIN
                </Text>
                <TextInput
                  value={pin}
                  onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad"
                  secureTextEntry
                  autoFocus
                  maxLength={4}
                  style={styles.pin}
                  placeholder="••••"
                  placeholderTextColor={colors.border}
                />
                <Button title={`Pay ${peso(amount)}`} disabled={pin.length < 4} onPress={() => setStep('processing')} style={{ backgroundColor: m.color, borderColor: m.color }} />
                <Pressable onPress={() => onClose(false)}>
                  <Text style={{ textAlign: 'center', color: colors.muted }}>Cancel</Text>
                </Pressable>
              </>
            )}
            {step === 'processing' && (
              <View style={{ alignItems: 'center', gap: 12, paddingVertical: space(6) }}>
                <ActivityIndicator size="large" color={m.color} />
                <Text variant="title">Processing payment…</Text>
              </View>
            )}
            {step === 'done' && (
              <View style={{ alignItems: 'center', gap: 10 }}>
                <Ionicons name="checkmark-circle" size={72} color={colors.success} />
                <Text variant="h2">Payment successful</Text>
                <Text variant="muted" style={{ textAlign: 'center' }}>
                  {peso(amount)} paid through {m.label}.
                </Text>
                <Text style={{ fontFamily: font.bold }}>Ref. No. {ref}</Text>
                <Button title="Done" onPress={() => onClose(true)} style={{ alignSelf: 'stretch' }} />
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** The cells of a QR-code look-alike: the three corner squares, and a fixed random pattern for the same seed. */
function qrGrid(seed: number, n: number) {
  let x = seed * 9301 + 49297;
  const rand = () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
  const finder = (r: number, c: number) => {
    for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
      const dr = r - r0;
      const dc = c - c0;
      if (dr >= -1 && dr <= 7 && dc >= -1 && dc <= 7) {
        if (dr < 0 || dc < 0 || dr > 6 || dc > 6) return false;
        return dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
      }
    }
    return null;
  };
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => finder(r, c) ?? rand() > 0.52));
}

/** A QR-code look-alike for the demo (it encodes nothing). Same amount, same pattern. */
function FakeQr({ seed }: { seed: number }) {
  const n = 25;
  const rows = qrGrid(seed, n);
  const cell = 7;
  return (
    <View style={styles.qr} accessibilityLabel="QR Ph code (demo)">
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {row.map((on, c) => (
            <View key={c} style={{ width: cell, height: cell, backgroundColor: on ? '#10283D' : '#FFFFFF' }} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  qr: { alignSelf: 'center', padding: 12, backgroundColor: '#FFFFFF', borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 430, alignSelf: 'center', backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: 'hidden', paddingBottom: space(6) },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: space(4) },
  pin: {
    alignSelf: 'center',
    width: 180,
    textAlign: 'center',
    fontSize: 30,
    letterSpacing: 16,
    borderBottomWidth: 2,
    borderBottomColor: colors.primary,
    paddingVertical: 8,
    color: colors.text,
    outlineStyle: 'none',
  } as object,
}));
