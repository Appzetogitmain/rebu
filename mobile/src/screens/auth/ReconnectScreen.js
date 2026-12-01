import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WifiOff } from 'lucide-react-native';
import { colors, spacing } from '../../theme';
import { useApp } from '../../context/AppContext';
import Screen from '../../components/Screen';
import Txt from '../../components/Txt';
import Button from '../../components/Button';

/** Shown at launch when there is a saved login but REBU can't be reached. */
export default function ReconnectScreen() {
  const { restoreSession, signOut } = useApp();
  const [trying, setTrying] = useState(false);
  const retry = async () => {
    setTrying(true);
    await restoreSession();
    setTrying(false);
  };
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.body}>
        <WifiOff size={56} color={colors.ink} strokeWidth={1.5} />
        <Txt variant="h1" center>
          Reconnecting…
        </Txt>
        <Txt variant="body" color={colors.textMuted} center>
          We can’t reach REBU right now. You’re still signed in, and we’ll keep
          trying. Check your internet connection.
        </Txt>
        <ActivityIndicator color={colors.primary} />
      </View>
      <View style={styles.actions}>
        <Button title="Try again" loading={trying} onPress={retry} />
        <Button title="Sign out" variant="ghost" onPress={signOut} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: spacing.lg,
  },
  actions: {
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
});
