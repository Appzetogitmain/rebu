// A host application waiting on the REBU team, seen by someone who has no
// account yet: she verified her number, chose "Host" and filled in the form,
// and approval is what will create her account. Until then there is nothing to
// sign in to, so this is where her number lands after OTP.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Image, StyleSheet, View } from 'react-native';
import { CircleAlert, Clock3, PartyPopper } from 'lucide-react-native';
import { colors, fonts, spacing } from '../../theme';
import { signupApi } from '../../api/client';
import { useApp } from '../../context/AppContext';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import Button from '../../components/Button';
import { Card } from '../../components/ListRow';

const fmt = t => {
  if (!t) return '';
  const d = new Date(t);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()}/${d.getMonth() + 1} · ${h % 12 || 12}:${m} ${
    h < 12 ? 'AM' : 'PM'
  }`;
};

const COPY = {
  pending: {
    title: 'Application under review',
    body: 'Our team is checking your photos and ID. This usually takes less than 24 hours. Your REBU account is created the moment it’s approved — sign in with this number again then.',
    icon: Clock3,
    color: colors.warning,
  },
  approved: {
    title: 'You’re a REBU host! 🎉',
    body: 'Your host account is ready. Sign in with your number to go online and start earning.',
    icon: PartyPopper,
    color: colors.success,
  },
  rejected: {
    title: 'Application not approved',
    body: 'Fix the points below and send it again, or join REBU as a user instead.',
    icon: CircleAlert,
    color: colors.danger,
  },
};

export default function HostPendingScreen({ navigation, route }) {
  const { phone, signupToken } = route.params || {};
  const { config } = useApp();
  const api = useMemo(() => signupApi(signupToken), [signupToken]);
  const sent = route.params?.application || null;
  const [app, setApp] = useState(sent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setBusy(true);
    try {
      const r = await api.hostStatus();
      if (r.application) setApp(r.application);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [api]);

  // The signup token dies after 45 minutes; verifying the number again is how
  // she comes back, so there is nothing to poll for. One read on open is enough.
  useEffect(() => {
    if (!sent) reload();
  }, [sent, reload]);

  const status = app?.status || 'pending';
  const copy = COPY[status] || COPY.pending;
  const photo = app?.photos?.[0];

  const joinAsUser = () => {
    Alert.alert(
      'Join as a user instead?',
      'Your host application will be withdrawn. You can apply again later from Profile → Become a host.',
      [
        { text: 'Keep waiting', style: 'cancel' },
        {
          text: 'Withdraw & join',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              if (status === 'pending') await api.withdrawHost();
              navigation.replace('ProfileSetup', { phone, signupToken });
            } catch (e) {
              setError(e.message);
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <Screen
      scroll
      edges={['top', 'bottom']}
      footer={
        <View style={styles.footer}>
          {error ? (
            <Txt variant="small" color={colors.danger} center>
              {error}
            </Txt>
          ) : null}
          {status === 'approved' ? (
            <Button
              title="Sign in as a host"
              onPress={() => navigation.popToTop()}
            />
          ) : status === 'rejected' ? (
            <>
              <Button
                title="Fix & send again"
                onPress={() =>
                  navigation.replace('HostSignup', { phone, signupToken })
                }
              />
              <Button
                title="Join as a user instead"
                variant="ghost"
                onPress={joinAsUser}
              />
            </>
          ) : (
            <>
              <Button
                title="Check again"
                loading={busy}
                variant="outline"
                onPress={reload}
              />
              <Button
                title="Join as a user instead"
                variant="ghost"
                onPress={joinAsUser}
              />
            </>
          )}
        </View>
      }
    >
      <Header title="Host application" />
      <View style={styles.body}>
        <View style={styles.hero}>
          {photo ? (
            <View>
              <Image source={{ uri: photo }} style={styles.avatar} />
              <View style={[styles.badge, { backgroundColor: copy.color }]}>
                <copy.icon size={16} color={colors.white} />
              </View>
            </View>
          ) : (
            <View style={[styles.badgeOnly, { backgroundColor: copy.color }]}>
              <copy.icon size={28} color={colors.white} />
            </View>
          )}
          <Txt variant="h2" center style={styles.title}>
            {copy.title}
          </Txt>
          <Txt variant="body" center color={colors.textMuted}>
            {copy.body}
          </Txt>
        </View>

        {status === 'rejected' && app?.reasons?.length ? (
          <Card style={styles.reasons}>
            {app.reasons.map(r => (
              <View key={r} style={styles.reason}>
                <CircleAlert size={16} color={colors.danger} />
                <Txt variant="small" style={styles.flex}>
                  {r}
                </Txt>
              </View>
            ))}
          </Card>
        ) : null}

        <Card style={styles.card}>
          <Txt variant="label">Your application</Txt>
          <Txt variant="small">Name · {app?.name || '—'}</Txt>
          <Txt variant="small">Number · +91 {phone || '—'}</Txt>
          <Txt variant="small">Sent · {fmt(app?.submittedAt) || '—'}</Txt>
          {app?.reviewedAt ? (
            <Txt variant="small">Reviewed · {fmt(app.reviewedAt)}</Txt>
          ) : null}
        </Card>

        {status === 'pending' && config?.settings?.hostApply?.autoApprove ? (
          <Txt variant="tiny" center style={styles.demo}>
            Applications are approved automatically about 20 seconds after
            sending.
          </Txt>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: spacing.md },
  footer: { paddingHorizontal: spacing.md, paddingTop: 10, gap: 6 },
  hero: { alignItems: 'center', paddingVertical: 12 },
  avatar: { width: 112, height: 112, borderRadius: 56 },
  badgeOnly: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { marginTop: 16, marginBottom: 6 },
  reasons: { marginTop: 18, gap: 10, backgroundColor: '#FFF1F1' },
  reason: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  card: { marginTop: 18, gap: 4 },
  demo: { marginTop: 14, paddingHorizontal: 20, fontFamily: fonts.medium },
});
