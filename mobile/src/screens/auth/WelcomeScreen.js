import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Smartphone, Video } from 'lucide-react-native';
import { colors, fonts, radius, shadow } from '../../theme';
import Txt from '../../components/Txt';
import Button from '../../components/Button';
import { LogoBadge } from '../../components/Logo';
import Screen from '../../components/Screen';

const COLLAGE = [47, 12, 48, 15, 45, 13];

export default function WelcomeScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  return (
    <Screen edges={[]} bg={colors.background}>
      <View style={styles.collage}>
        {COLLAGE.map((n, i) => (
          <Image
            key={n}
            source={{ uri: `https://i.pravatar.cc/600?img=${n}` }}
            style={[
              styles.tile,
              {
                left: `${(i % 3) * 33 - 3}%`,
                top: Math.floor(i / 3) * 196 + (i % 3 === 1 ? -36 : 8),
                transform: [{ rotate: `${(i % 3) * 3 - 3}deg` }],
              },
            ]}
          />
        ))}
        <LinearGradient
          colors={[
            'rgba(243,238,251,0)',
            'rgba(243,238,251,0.7)',
            colors.background,
          ]}
          locations={[0.35, 0.7, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.activePill, { top: insets.top + 12 }]}>
          <View style={styles.dot} />
          <Txt variant="tiny" color={colors.ink}>
            Verified hosts · 18+
          </Txt>
        </View>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 20 }]}>
        <LogoBadge size={172} style={styles.badge} />
        <View style={styles.liveTag}>
          <Video size={13} color={colors.secondary} />
          <Txt variant="tiny" color={colors.secondary}>
            LIVE VIDEO CHAT
          </Txt>
        </View>
        <Txt style={styles.headline}>
          Meet. Call.{' '}
          <Txt style={[styles.headline, { color: colors.primary }]}>
            Connect.
          </Txt>
        </Txt>
        <Txt
          variant="body"
          color={colors.textMuted}
          center
          style={{ marginTop: 6, marginBottom: 24 }}
        >
          Video & voice call with verified hosts — anytime, in your language.
        </Txt>

        <Button
          title="Continue with Phone"
          icon={Smartphone}
          onPress={() => navigation.navigate('PhoneLogin')}
        />
        <Txt variant="tiny" center style={{ marginTop: 18, lineHeight: 17 }}>
          By tapping Continue, you agree to our{' '}
          <Txt variant="tiny" color={colors.primary}>
            Terms of Service
          </Txt>
          . See how we use your data in our{' '}
          <Txt variant="tiny" color={colors.primary}>
            Privacy Policy
          </Txt>
          .
        </Txt>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  collage: { height: 390, overflow: 'hidden' },
  tile: {
    position: 'absolute',
    width: '36%',
    aspectRatio: 0.78,
    borderRadius: radius.lg,
  },
  activePill: {
    position: 'absolute',
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 15,
    ...shadow.soft,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  bottom: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    marginTop: -30,
  },
  badge: { marginTop: -40, marginBottom: 4 },
  liveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    marginBottom: 14,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  headline: {
    fontFamily: fonts.extrabold,
    fontSize: 32,
    lineHeight: 40,
    color: colors.ink,
    letterSpacing: -0.8,
    textAlign: 'center',
  },
});
