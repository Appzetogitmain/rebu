// KYC: the host sends her Aadhaar card and the bank account (and optional UPI
// ID) she wants to be paid into. An admin checks it once. After that the
// account is read-only here — only REBU can change it, so nobody can quietly
// move a host's earnings to another account.
import React, { useCallback, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  BadgeCheck,
  Camera,
  Clock,
  Lock,
  ShieldAlert,
  X,
} from 'lucide-react-native';
import { uploadImage } from '../../api/client';
import { colors, fonts, radius, spacing } from '../../theme';
import { useApp } from '../../context/AppContext';
import { useSocketEvent } from '../../api/socket';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import Input from '../../components/Input';
import Button from '../../components/Button';
import { Card } from './kit';
import PhotoSourceSheet from '../../components/PhotoSourceSheet';
import { useSecureScreen } from '../../utils/secure';

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI = /^[\w.-]{2,}@[a-zA-Z]{2,}$/;

const groups = n => n.replace(/(\d{4})(?=\d)/g, '$1 ').trim();

function Shot({ label, uri, onPick, onClear }) {
  return (
    <View style={styles.shotWrap}>
      <Pressable style={styles.shot} onPress={onPick}>
        {uri ? (
          <Image source={{ uri }} style={styles.shotImg} />
        ) : (
          <View style={styles.shotEmpty}>
            <Camera size={22} color={colors.textFaint} />
            <Txt variant="small" color={colors.textMuted}>
              Add photo
            </Txt>
          </View>
        )}
      </Pressable>
      {uri ? (
        <Pressable style={styles.clear} hitSlop={8} onPress={onClear}>
          <X size={14} color={colors.white} />
        </Pressable>
      ) : null}
      <Txt variant="small" color={colors.textMuted} style={styles.shotLabel}>
        {label}
      </Txt>
    </View>
  );
}

function Line({ label, value }) {
  return (
    <View style={styles.line}>
      <Txt variant="small" color={colors.textMuted}>
        {label}
      </Txt>
      <Txt variant="label">{value || '—'}</Txt>
    </View>
  );
}

/** Verified or waiting: nothing here can be edited. */
function ReadOnly({ kyc }) {
  const pending = kyc.status === 'pending';
  return (
    <>
      <Card style={styles.banner}>
        <View style={styles.bannerRow}>
          {pending ? (
            <Clock size={22} color={colors.warning} />
          ) : (
            <BadgeCheck size={22} color={colors.success} />
          )}
          <View style={styles.flex}>
            <Txt
              variant="label"
              color={pending ? colors.warning : colors.success}
            >
              {pending ? 'Being checked' : 'Verified'}
            </Txt>
            <Txt variant="small" color={colors.textMuted}>
              {pending
                ? 'REBU is checking your documents. This usually takes a few hours. You can withdraw once it’s done.'
                : 'Your earnings are paid into this account only.'}
            </Txt>
          </View>
        </View>
      </Card>

      <Card title="Aadhaar">
        <Line label="Name on the card" value={kyc.aadhaar?.name} />
        <Line label="Aadhaar number" value={kyc.aadhaar?.number} />
      </Card>

      <Card title="Bank account">
        <Line label="Account holder" value={kyc.bank?.holder} />
        <Line label="Account number" value={kyc.bank?.account} />
        <Line label="IFSC" value={kyc.bank?.ifsc} />
        {kyc.bank?.bankName ? (
          <Line label="Bank" value={kyc.bank.bankName} />
        ) : null}
        {kyc.upi ? <Line label="UPI ID" value={kyc.upi} /> : null}
      </Card>

      <View style={styles.lockRow}>
        <Lock size={16} color={colors.textFaint} />
        <Txt variant="small" color={colors.textMuted} style={styles.flex}>
          For your safety only REBU can change these details. Contact support
          from Help if your account has changed.
        </Txt>
      </View>
    </>
  );
}

export default function KycScreen({ navigation }) {
  useSecureScreen();
  const { kyc, refreshKyc, submitKyc } = useApp();
  useFocusEffect(
    useCallback(() => {
      refreshKyc();
    }, [refreshKyc]),
  );
  useSocketEvent('kyc:update', refreshKyc);

  const [f, setF] = useState({
    aadhaarName: '',
    aadhaarNumber: '',
    holder: '',
    account: '',
    account2: '',
    ifsc: '',
    bankName: '',
    upi: '',
  });
  const [front, setFront] = useState(null);
  const [back, setBack] = useState(null);
  const [picking, setPicking] = useState(null); // 'front' | 'back'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const digits = f.aadhaarNumber.replace(/\D/g, '');

  const errors = {
    ifsc:
      f.ifsc.length === 11 && !IFSC.test(f.ifsc) ? 'Check the IFSC code' : null,
    account2:
      f.account2 && f.account2 !== f.account
        ? 'The account numbers don’t match'
        : null,
    upi:
      f.upi && !UPI.test(f.upi) ? 'Enter a valid UPI ID, like name@bank' : null,
  };

  // Everything still needed, in the order the form asks for it: shown under the
  // button, and listed in full if she presses it before the form is complete.
  const missing = [
    f.aadhaarName.trim().length > 1 ? null : 'the name on your Aadhaar card',
    digits.length === 12 ? null : 'your 12-digit Aadhaar number',
    front ? null : 'a photo of the front of your Aadhaar card',
    back ? null : 'a photo of the back of your Aadhaar card',
    f.holder.trim().length > 1 ? null : 'the account holder’s name',
    /^\d{9,18}$/.test(f.account) ? null : 'your bank account number',
    f.account2 === f.account
      ? null
      : 'the account number typed again to confirm',
    IFSC.test(f.ifsc) ? null : 'a valid IFSC code',
    !f.upi || UPI.test(f.upi) ? null : 'a valid UPI ID (or leave it empty)',
  ].filter(Boolean);

  const submit = async () => {
    if (missing.length) {
      Alert.alert(
        'Almost there',
        `Please add:\n\n${missing.map(m => `•  ${m}`).join('\n')}`,
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      const [frontUrl, backUrl] = await Promise.all([
        uploadImage(front),
        uploadImage(back),
      ]);
      await submitKyc({
        aadhaarName: f.aadhaarName.trim(),
        aadhaarNumber: digits,
        aadhaarFront: frontUrl,
        aadhaarBack: backUrl,
        holder: f.holder.trim(),
        account: f.account,
        ifsc: f.ifsc.toUpperCase(),
        bankName: f.bankName.trim() || undefined,
        upi: f.upi.trim(),
      });
      Alert.alert(
        'Sent for checking',
        'REBU will check your details, usually within a few hours. You’ll get a notification when it’s done.',
        [{ text: 'OK', onPress: () => navigation.goBack() }],
      );
    } catch (e) {
      setError(
        e.details?.length
          ? `${e.message} ${e.details.map(d => d.message).join(' · ')}`
          : e.message,
      );
    } finally {
      setBusy(false);
    }
  };

  const locked = kyc.status === 'pending' || kyc.status === 'verified';

  return (
    <Screen
      scroll
      edges={['bottom']}
      footer={
        locked ? null : (
          <View style={styles.pad}>
            {error ? (
              <Txt variant="small" color={colors.danger} style={styles.err}>
                {error}
              </Txt>
            ) : missing.length ? (
              <Txt
                variant="small"
                color={colors.textMuted}
                style={styles.err}
                center
              >
                {missing.length === 1
                  ? `Still needed: ${missing[0]}.`
                  : `Still needed: ${missing[0]}, and ${
                      missing.length - 1
                    } more.`}
              </Txt>
            ) : null}
            <Button
              title={busy ? 'Sending…' : 'Send for verification'}
              disabled={busy}
              loading={busy}
              onPress={submit}
            />
          </View>
        )
      }
    >
      <Header
        title="KYC verification"
        subtitle={
          locked
            ? 'Your identity and payout account'
            : 'Needed before your first withdrawal'
        }
      />
      <View style={styles.body}>
        {locked ? (
          <ReadOnly kyc={kyc} />
        ) : (
          <>
            {kyc.status === 'rejected' ? (
              <Card style={styles.banner}>
                <View style={styles.bannerRow}>
                  <ShieldAlert size={22} color={colors.danger} />
                  <View style={styles.flex}>
                    <Txt variant="label" color={colors.danger}>
                      Please send these again
                    </Txt>
                    <Txt variant="small" color={colors.textMuted}>
                      {kyc.reason}
                    </Txt>
                  </View>
                </View>
              </Card>
            ) : null}

            <Txt variant="h3" style={styles.h}>
              Aadhaar card
            </Txt>
            <Txt variant="small" color={colors.textMuted} style={styles.note}>
              Your documents are private. Only REBU’s verification team sees
              them, never other users.
            </Txt>
            <Input
              label="Name on your Aadhaar card"
              value={f.aadhaarName}
              onChangeText={v => set('aadhaarName', v)}
              placeholder="Full name"
              autoCapitalize="words"
              style={styles.field}
            />
            <Input
              label="Aadhaar number"
              value={groups(digits)}
              onChangeText={v =>
                set('aadhaarNumber', v.replace(/\D/g, '').slice(0, 12))
              }
              placeholder="2345 6789 0124"
              keyboardType="number-pad"
              style={styles.field}
            />
            <View style={styles.shots}>
              <Shot
                label="Front"
                uri={front}
                onPick={() => setPicking('front')}
                onClear={() => setFront(null)}
              />
              <Shot
                label="Back"
                uri={back}
                onPick={() => setPicking('back')}
                onClear={() => setBack(null)}
              />
            </View>

            <Txt variant="h3" style={styles.h}>
              Bank account
            </Txt>
            <Txt variant="small" color={colors.textMuted} style={styles.note}>
              Use an account in your own name — it must match your Aadhaar card.
            </Txt>
            <Input
              label="Account holder’s name"
              value={f.holder}
              onChangeText={v => set('holder', v)}
              placeholder="As printed on your passbook"
              autoCapitalize="words"
              style={styles.field}
            />
            <Input
              label="Account number"
              value={f.account}
              onChangeText={v =>
                set('account', v.replace(/\D/g, '').slice(0, 18))
              }
              placeholder="9–18 digits"
              keyboardType="number-pad"
              secureTextEntry
              style={styles.field}
            />
            <Input
              label="Confirm account number"
              value={f.account2}
              onChangeText={v =>
                set('account2', v.replace(/\D/g, '').slice(0, 18))
              }
              placeholder="Type it again"
              keyboardType="number-pad"
              error={errors.account2}
              style={styles.field}
            />
            <Input
              label="IFSC code"
              value={f.ifsc}
              onChangeText={v =>
                set(
                  'ifsc',
                  v
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, '')
                    .slice(0, 11),
                )
              }
              placeholder="HDFC0001234"
              autoCapitalize="characters"
              error={errors.ifsc}
              style={styles.field}
            />
            <Input
              label="Bank name (optional)"
              value={f.bankName}
              onChangeText={v => set('bankName', v)}
              placeholder="HDFC Bank"
              style={styles.field}
            />

            <Txt variant="h3" style={styles.h}>
              UPI ID (optional)
            </Txt>
            <Txt variant="small" color={colors.textMuted} style={styles.note}>
              Add one if you’d rather be paid by UPI. It must belong to the same
              bank account.
            </Txt>
            <Input
              label="UPI ID"
              value={f.upi}
              onChangeText={v => set('upi', v.trim())}
              placeholder="name@bank"
              autoCapitalize="none"
              error={errors.upi}
              style={styles.field}
            />

            <View style={styles.lockRow}>
              <Lock size={16} color={colors.textFaint} />
              <Txt variant="small" color={colors.textMuted} style={styles.flex}>
                Once REBU verifies these, only REBU can change them. Check every
                digit before you send.
              </Txt>
            </View>
          </>
        )}
      </View>

      <PhotoSourceSheet
        visible={!!picking}
        onClose={() => setPicking(null)}
        onPicked={uri => (picking === 'front' ? setFront(uri) : setBack(uri))}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, gap: spacing.sm },
  flex: { flex: 1 },
  pad: { padding: spacing.lg },
  h: { marginTop: spacing.md },
  note: { marginBottom: spacing.xs },
  field: { marginTop: spacing.sm },
  err: { marginBottom: spacing.sm },
  banner: { marginBottom: spacing.sm },
  bannerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  shots: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.sm },
  shotWrap: { flex: 1 },
  shot: {
    aspectRatio: 1.6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  shotImg: { width: '100%', height: '100%' },
  shotEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  shotLabel: { marginTop: 4, fontFamily: fonts.medium },
  clear: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink,
  },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 8,
  },
  lockRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    marginTop: spacing.md,
  },
});
