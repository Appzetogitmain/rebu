// Straight after a new number is verified: which side of REBU are you joining?
//
//   User  → finish a short profile and you are in the app at once.
//   Host  → fill in the application. No account is created and there is no way
//           into the app until the REBU team approves it.
//
// Only a number REBU has never seen reaches this screen; everyone else is
// signed in by /auth/otp/verify (see OtpScreen).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {
  BadgeCheck,
  ChevronRight,
  Clock3,
  Heart,
  IndianRupee,
  ShieldCheck,
  Video,
} from 'lucide-react-native';
import { colors, fonts, radius, shadow, spacing } from '../../theme';
import { signupApi } from '../../api/client';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import { Card } from '../../components/ListRow';

function Choice({ icon: Icon, tint, title, sub, points, onPress, disabled }) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.choice,
        disabled && styles.disabled,
        pressed && { opacity: 0.85 },
      ]}
    >
      <View style={styles.choiceTop}>
        <View style={[styles.choiceIcon, { backgroundColor: tint }]}>
          <Icon size={22} color={colors.white} />
        </View>
        <View style={styles.flex}>
          <Txt variant="h3">{title}</Txt>
          <Txt variant="small">{sub}</Txt>
        </View>
        {disabled ? null : <ChevronRight size={20} color={colors.textFaint} />}
      </View>
      <View style={styles.points}>
        {points.map(([P, text]) => (
          <View key={text} style={styles.point}>
            <P size={14} color={colors.textMuted} />
            <Txt variant="tiny" style={styles.flex}>
              {text}
            </Txt>
          </View>
        ))}
      </View>
    </Pressable>
  );
}

export default function RoleChoiceScreen({ navigation, route }) {
  const { phone, signupToken, application } = route.params || {};
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    signupApi(signupToken)
      .rules()
      .then(setInfo)
      .catch(e => setError(e.message));
  }, [signupToken]);

  const go = screen =>
    navigation.navigate(screen, {
      phone,
      signupToken,
      maxRate: info?.rates?.video?.slice(-1)[0],
    });

  if (error) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header />
        <View style={styles.center}>
          <Txt variant="body" center color={colors.danger}>
            {error}
          </Txt>
          <Txt
            variant="label"
            color={colors.primary}
            onPress={() => navigation.popToTop()}
          >
            Start again
          </Txt>
        </View>
      </Screen>
    );
  }
  if (!info) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header />
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </Screen>
    );
  }

  const { rules } = info;
  const hostsClosed = !info.hostApplications;
  // With "Women only" switched back on, say so before she fills in five steps.
  const hostSub = hostsClosed
    ? 'Closed right now — join as a user for now'
    : rules.womenOnly
    ? 'Women only · reviewed by the REBU team'
    : 'Any gender · reviewed by the REBU team';

  return (
    <Screen scroll edges={['top', 'bottom']}>
      <Header />
      <View style={styles.body}>
        <LinearGradient
          colors={colors.gradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.badge}
        >
          <BadgeCheck size={30} color={colors.white} />
        </LinearGradient>
        <Txt variant="h1" center>
          Number verified
        </Txt>
        <Txt variant="body" color={colors.textMuted} center style={styles.sub}>
          +91 {phone || info.phone} is yours. How do you want to join REBU?
        </Txt>

        {application?.status === 'rejected' ? (
          <Card style={styles.rejected}>
            <Txt variant="label">Your last host application wasn’t approved</Txt>
            {(application.reasons || []).map(r => (
              <Txt key={r} variant="small">
                · {r}
              </Txt>
            ))}
            <Txt variant="small">
              You can fix it and apply again, or join as a user.
            </Txt>
          </Card>
        ) : null}

        <Choice
          icon={Heart}
          tint={colors.primary}
          title="Join as a User"
          sub="Call, chat and watch lives"
          points={[
            [Video, 'Video and voice calls with verified hosts'],
            [ShieldCheck, 'Ready in a minute — just a name, age and photo'],
          ]}
          onPress={() => go('ProfileSetup')}
        />
        <Choice
          icon={IndianRupee}
          tint={colors.secondary}
          title="Apply as a Host"
          sub={hostSub}
          disabled={hostsClosed}
          points={[
            [IndianRupee, 'Earn from calls, chats, gifts and lives'],
            [
              Clock3,
              `Checked by our team first — usually under 24 hours. You can’t sign in until it’s approved.`,
            ],
          ]}
          onPress={() => go('HostSignup')}
        />

        <Txt variant="tiny" center style={styles.note}>
          Hosts are verified with a selfie and a government ID. Your REBU account
          is created only once the team approves your application.
        </Txt>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: spacing.lg,
  },
  body: { paddingHorizontal: spacing.md, paddingBottom: spacing.lg },
  badge: {
    alignSelf: 'center',
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    ...shadow.glow,
  },
  sub: { marginTop: 8, marginBottom: 22 },
  rejected: { marginBottom: 14, gap: 4, backgroundColor: '#FFF1F1' },
  choice: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: 14,
    ...shadow.soft,
  },
  disabled: { opacity: 0.5 },
  choiceTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  choiceIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  points: { marginTop: 12, gap: 8 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  note: {
    marginTop: 6,
    paddingHorizontal: 10,
    lineHeight: 17,
    fontFamily: fonts.medium,
  },
});
