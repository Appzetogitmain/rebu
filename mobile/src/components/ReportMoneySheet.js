// "Report a problem" for one transaction: a recharge that failed or is stuck,
// a call or coin charge that looks wrong. Sends a support ticket with the
// record attached so REBU can check it (shows in the admin panel as high priority).
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, spacing } from '../theme';
import { post } from '../api/client';
import Sheet from './Sheet';
import Txt from './Txt';
import Chip from './Chip';
import Input from './Input';
import Button from './Button';

const REASONS = {
  recharge: [
    'Paid but didn’t get coins',
    'Charged twice',
    'Wrong number of coins',
    'Other',
  ],
  other: [
    'Charged the wrong amount',
    'Charged twice',
    'Call cut but I was charged',
    'I didn’t do this',
    'Other',
  ],
};

export default function ReportMoneySheet({ tx, onClose, onSent }) {
  const reasons = tx?.type === 'recharge' ? REASONS.recharge : REASONS.other;
  const [reason, setReason] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      await post('/reports/support', {
        subject: reason,
        category: 'Payment issue',
        message:
          text.trim() ||
          `${reason}: ${tx.title}${tx.sub ? ` (${tx.sub})` : ''}, ${tx.time}.`,
        ref: tx.ref,
      });
      onSent();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!tx} onClose={onClose} title="Report a problem">
      {tx ? (
        <View style={styles.body}>
          <View style={styles.what}>
            <Txt variant="label">{tx.title}</Txt>
            <Txt variant="small">
              {tx.sub ? `${tx.sub} · ` : ''}
              {tx.time}
            </Txt>
          </View>
          <Txt variant="label" style={styles.label}>
            What went wrong?
          </Txt>
          <View style={styles.chips}>
            {reasons.map(r => (
              <Chip
                key={r}
                small
                label={r}
                selected={reason === r}
                onPress={() => setReason(r)}
              />
            ))}
          </View>
          <Input
            label="Anything else we should know? (optional)"
            value={text}
            onChangeText={setText}
            multiline
            maxLength={1000}
            placeholder="e.g. UPI reference number, time of the call"
            style={styles.field}
          />
          {error ? (
            <Txt variant="small" color={colors.danger} style={styles.error}>
              {error}
            </Txt>
          ) : null}
          <Button
            title="Send to REBU support"
            onPress={send}
            loading={busy}
            disabled={!reason || busy}
          />
          <Txt variant="tiny" center style={styles.note}>
            We check the server records for this transaction and reply here,
            usually within 24 hours.
          </Txt>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.md },
  what: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  label: { marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  field: { marginBottom: 12 },
  error: { marginBottom: 8 },
  note: { marginTop: 10, color: colors.textMuted },
});
