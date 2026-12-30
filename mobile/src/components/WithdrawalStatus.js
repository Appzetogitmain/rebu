// What happened to a withdrawal: the admin's answer, when to expect the money,
// and "did it arrive?" once it's approved.
import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { useApp } from '../context/AppContext';
import { timeLabel } from '../data/economy';
import Txt from './Txt';
import Button from './Button';
import Input from './Input';
import Sheet from './Sheet';

/** The line under a withdrawal, or null when there's nothing to add. */
function message(w) {
  if (w.status === 'requested')
    return { text: 'Waiting for admin approval', color: colors.textMuted };
  if (w.status === 'rejected')
    return {
      text: `Rejected by admin${w.note ? `: ${w.note}` : ''}. The amount is back in your balance.`,
      color: colors.danger,
    };
  if (w.receipt?.status === 'received')
    return {
      text: `You confirmed this payment · ${timeLabel(w.receipt.at)}`,
      color: colors.success,
    };
  if (w.receipt?.status === 'not_received')
    return {
      text: 'You reported this as not received. The team is checking it.',
      color: colors.danger,
    };
  if (w.status === 'paid')
    return {
      text: `Payment sent${w.utr ? ` · UTR ${w.utr}` : ''}`,
      color: colors.success,
    };
  return {
    text: w.eta
      ? `Approved by admin · expected in ${w.eta.text}`
      : 'Approved by admin',
    color: colors.success,
  };
}

export default function WithdrawalStatus({ withdrawal: w, onChanged }) {
  const { confirmWithdrawal } = useApp();
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const m = message(w);
  const reported = w.receipt?.status === 'not_received';
  const early =
    w.status === 'processing' && w.eta?.by && new Date(w.eta.by) > new Date();

  const answer = async received => {
    setBusy(true);
    try {
      await confirmWithdrawal(w.id, received, received ? '' : note.trim());
      setReporting(false);
      setNote('');
      onChanged?.();
    } catch (e) {
      Alert.alert('Couldn’t save your answer', e.message);
    } finally {
      setBusy(false);
    }
  };

  const received = () =>
    Alert.alert(
      'Payment received?',
      'Check your bank or UPI app first. You can’t change this later.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, received', onPress: () => answer(true) },
      ],
    );

  return (
    <View style={styles.wrap}>
      <Txt variant="small" color={m.color}>
        {m.text}
      </Txt>
      {w.canConfirm ? (
        <View style={styles.row}>
          <Button
            title="Payment received"
            size="sm"
            full={false}
            style={styles.btn}
            disabled={busy}
            onPress={received}
          />
          {reported ? null : (
            <Button
              title="Not received"
              size="sm"
              variant="outline"
              full={false}
              style={styles.btn}
              disabled={busy}
              onPress={() => setReporting(true)}
            />
          )}
        </View>
      ) : null}
      <Sheet
        visible={reporting}
        onClose={() => setReporting(false)}
        title="Payment not received?"
      >
        <Txt variant="small" style={styles.info}>
          {early
            ? `The expected time (${w.eta.text}) hasn’t passed yet, so it may still arrive. You can report it now if something looks wrong.`
            : 'We’ll tell the REBU team to check this payment.'}
        </Txt>
        <Input
          placeholder="Add a note (optional)"
          value={note}
          onChangeText={setNote}
          maxLength={300}
        />
        <Button
          title="Report not received"
          style={styles.send}
          loading={busy}
          disabled={busy}
          onPress={() => answer(false)}
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 6, gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { flexGrow: 1 },
  info: { marginBottom: 12 },
  send: { marginTop: 14 },
});
