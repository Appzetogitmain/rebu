// The host's two call switches, side by side: "Available for audio calls" and
// "Available for video calls". Whatever she turns on is what users can call her
// for; both off means she's offline. Saved on the server straight away.
import React from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Phone, Video } from 'lucide-react-native';
import { colors, fonts, radius } from '../theme';
import { useApp } from '../context/AppContext';
import { hapticLight } from '../utils/haptics';
import Txt from './Txt';

const OPTIONS = [
  { type: 'voice', icon: Phone, title: 'Audio calls', label: 'Available for audio calls' },
  { type: 'video', icon: Video, title: 'Video calls', label: 'Available for video calls' },
];

export default function CallAvailability({ style, compact }) {
  const { hostAvail, setHostAvailable, hostRates, user } = useApp();
  // Call types REBU has turned off for her (admin panel → host → Controls).
  const locks = user?.server?.host?.adminOff || {};
  const lockReason = user?.server?.host?.adminOffReason || '';
  const on = hostAvail.video || hostAvail.voice;
  const summary = hostAvail.video && hostAvail.voice
    ? 'Users can audio and video call you now.'
    : hostAvail.voice
    ? 'Users can audio call you now. Video calls are off.'
    : hostAvail.video
    ? 'Users can video call you now. Audio calls are off.'
    : 'You’re offline. Tap a button to start taking calls.';

  return (
    <View style={[styles.card, style]}>
      <View style={styles.head}>
        <View style={[styles.dot, on && styles.dotOn]} />
        <Txt style={styles.title}>{on ? 'You’re online' : 'You’re offline'}</Txt>
      </View>
      {!compact ? <Txt style={styles.summary}>{summary}</Txt> : null}
      <View style={styles.row}>
        {OPTIONS.map(o => {
          const locked = !!locks[o.type];
          const active = hostAvail[o.type] && !locked;
          const rate = hostRates?.[o.type];
          return (
            <Pressable
              key={o.type}
              accessibilityRole="switch"
              accessibilityState={{ checked: active, disabled: locked }}
              accessibilityLabel={o.label}
              onPress={() => {
                hapticLight();
                if (locked)
                  Alert.alert(
                    `${o.title} turned off by REBU`,
                    `${lockReason ? `${lockReason}\n\n` : ''}Contact support if you think this is a mistake.`,
                  );
                else setHostAvailable(o.type, !active);
              }}
              style={({ pressed }) => [
                styles.btn,
                active && styles.btnOn,
                locked && styles.btnLocked,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.icon, active && styles.iconOn]}>
                <o.icon
                  size={20}
                  color={active ? colors.white : colors.textMuted}
                />
              </View>
              <Txt style={[styles.btnTitle, active && styles.btnTitleOn]}>
                {o.title}
              </Txt>
              <Txt
                style={[
                  styles.state,
                  active && styles.stateOn,
                  locked && styles.stateLocked,
                ]}
              >
                {locked
                  ? 'Turned off by REBU'
                  : active
                  ? 'Available ✓'
                  : 'Off · tap to turn on'}
              </Txt>
              {rate ? (
                <Txt style={styles.rate}>{rate} coins/min</Txt>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.textFaint,
  },
  dotOn: { backgroundColor: colors.online },
  title: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  summary: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 4,
  },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    paddingVertical: 12,
    paddingHorizontal: 12,
    gap: 4,
  },
  btnOn: { backgroundColor: '#E6F7EE', borderColor: colors.success },
  btnLocked: { opacity: 0.6, borderStyle: 'dashed' },
  pressed: { opacity: 0.8 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  iconOn: { backgroundColor: colors.success },
  btnTitle: { fontFamily: fonts.bold, fontSize: 15, color: colors.textMuted },
  btnTitleOn: { color: colors.text },
  state: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.textMuted },
  stateOn: { color: colors.success },
  stateLocked: { color: colors.danger },
  rate: { fontFamily: fonts.medium, fontSize: 12, color: colors.textFaint },
});
