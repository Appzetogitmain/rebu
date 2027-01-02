// Straight after a new number is verified: which side of REBU are you joining?
//
//   User  → finish a short profile and you are in the app at once.
//   Host  → fill in the application. No account is created and there is no way
//           into the app until the REBU team approves it.
//
// Only a number REBU has never seen reaches this screen; everyone else is
// signed in by /auth/otp/verify (see OtpScreen).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Clock3, IndianRupee, ShieldCheck, Video } from 'lucide-react-native';
import { bloom, fonts, space } from '../../theme';
import { signupApi } from '../../api/client';
import { maskPhone } from '../../utils/format';
import Screen from '../../components/Screen';
import Txt from '../../components/Txt';
import BloomBackground from '../../components/BloomBackground';
import CircularBackButton from '../../components/CircularBackButton';
import VerificationBadge from '../../components/VerificationBadge';
import RoleSelectionCard from '../../components/RoleSelectionCard';
import VerificationInfoFooter from '../../components/VerificationInfoFooter';
import GlossyHeart from '../../components/art/GlossyHeart';
import GlossyRupeeCoin from '../../components/art/GlossyRupeeCoin';

/**
 * The gradient and the floating back button sit outside the scroller, so the
 * wash reaches under the status bar and the button never scrolls away.
 */
function Frame({ children, center }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <BloomBackground glowTop={insets.top - 70} glowHeight={440} />
      <Screen
        scroll={!center}
        edges={['top', 'bottom']}
        bg="transparent"
        contentStyle={center ? styles.fill : styles.content}
      >
        {children}
      </Screen>
      <CircularBackButton style={[styles.back, { top: insets.top + 6 }]} />
    </View>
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
      <Frame center>
        <View style={styles.center}>
          <Txt style={styles.error}>{error}</Txt>
          <Txt
            style={styles.again}
            accessibilityRole="button"
            onPress={() => navigation.popToTop()}
          >
            Start again
          </Txt>
        </View>
      </Frame>
    );
  }
  if (!info) {
    return (
      <Frame center>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={bloom.pink} />
        </View>
      </Frame>
    );
  }

  const { rules } = info;
  const hostsClosed = !info.hostApplications;
  // With "Women only" switched back on, say so before she fills in five steps.
  const hostSubtitle = hostsClosed
    ? 'Closed right now'
    : rules.womenOnly
    ? 'Women only'
    : 'Any gender';

  return (
    <Frame>
      <View style={styles.hero}>
        <VerificationBadge size={104} />
        <Txt style={styles.heading}>Number verified</Txt>
        <Txt style={styles.phone}>{maskPhone(phone || info.phone)}</Txt>
      </View>

      <Txt style={styles.section}>How do you want to join REBU?</Txt>

      <View style={styles.cards}>
        {application?.status === 'rejected' ? (
          <View style={styles.rejected}>
            <Txt style={styles.rejectedTitle}>
              Your last host application wasn’t approved
            </Txt>
            {(application.reasons || []).map(r => (
              <Txt key={r} style={styles.rejectedLine}>
                · {r}
              </Txt>
            ))}
            <Txt style={styles.rejectedLine}>
              You can fix it and apply again, or join as a user.
            </Txt>
          </View>
        ) : null}

        <RoleSelectionCard
          art={<GlossyHeart size={34} />}
          artTint={bloom.userTint}
          chevronTint={bloom.userTint}
          chevronColor={bloom.pinkDeep}
          title="Join as a User"
          subtitle="Call, chat and watch live streams"
          features={[
            { icon: Video, text: 'Video and voice calls with verified hosts' },
            { icon: ShieldCheck, text: 'Start with your name, age and photo' },
          ]}
          onPress={() => go('ProfileSetup')}
        />
        <View style={styles.gap} />
        <RoleSelectionCard
          art={<GlossyRupeeCoin size={34} />}
          artTint={bloom.hostTint}
          chevronTint={bloom.hostTint}
          chevronColor={bloom.purple}
          title="Apply as a Host"
          subtitle={hostSubtitle}
          features={[
            {
              icon: IndianRupee,
              text: 'Earn from calls, chats, gifts and live streams',
            },
            { icon: Clock3, text: 'Review usually takes under 24 hours' },
          ]}
          disabled={hostsClosed}
          delay={90}
          onPress={() => go('HostSignup')}
        />
      </View>

      <VerificationInfoFooter style={styles.footer}>
        Hosts need photos, an Aadhaar card and a PAN number. Your host
        account is created after approval. You can sign in once approved.
      </VerificationInfoFooter>
    </Frame>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: bloom.bgTop },
  back: { position: 'absolute', left: 0 },
  // Clears the floating back button without pushing the badge down.
  content: { paddingTop: space[12] + space[1], paddingBottom: space[8] },
  fill: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
    paddingHorizontal: space[5],
    paddingBottom: space[12],
  },
  error: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 22,
    color: bloom.pinkDeep,
    textAlign: 'center',
  },
  again: {
    fontFamily: fonts.bold,
    fontSize: 15,
    lineHeight: 22,
    color: bloom.purple,
  },

  hero: { alignItems: 'center', paddingHorizontal: space[5] },
  heading: {
    marginTop: space[4],
    fontFamily: fonts.extrabold,
    fontSize: 36,
    lineHeight: 44,
    letterSpacing: -0.9,
    color: bloom.text,
    textAlign: 'center',
  },
  phone: {
    marginTop: space[1] + 2,
    fontFamily: fonts.medium,
    fontSize: 19,
    lineHeight: 26,
    letterSpacing: 0.2,
    color: bloom.phone,
    textAlign: 'center',
  },

  section: {
    marginTop: space[7],
    marginBottom: space[4],
    paddingHorizontal: space[5],
    fontFamily: fonts.extrabold,
    fontSize: 21,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: bloom.text,
  },

  cards: { paddingHorizontal: space[4] },
  gap: { height: space[4] },

  rejected: {
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderRadius: space[4],
    borderWidth: 1,
    borderColor: bloom.border,
    padding: space[4],
    marginBottom: space[4],
    gap: space[1],
  },
  rejectedTitle: {
    fontFamily: fonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: bloom.pinkDeep,
  },
  rejectedLine: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: bloom.textBody,
  },

  footer: { marginTop: space[6] },
});
