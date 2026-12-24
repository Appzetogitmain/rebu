import React from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Download, Wrench } from 'lucide-react-native';
import { colors, spacing } from '../../theme';
import { APP_VERSION } from '../../api/client';
import { useApp } from '../../context/AppContext';
import Screen from '../../components/Screen';
import Txt from '../../components/Txt';
import Button from '../../components/Button';

const STORE = 'market://details?id=com.rebu.app';
const STORE_WEB = 'https://play.google.com/store/apps/details?id=com.rebu.app';

/** Full-screen stop set in the admin panel: maintenance mode, or a required update. */
export default function AppGateScreen({ gate }) {
  const { config, reloadConfig } = useApp();
  const update = gate === 'update';
  const Icon = update ? Download : Wrench;
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.body}>
        <Icon size={56} color={colors.ink} strokeWidth={1.5} />
        <Txt variant="h1" center>
          {update ? 'Update REBU' : 'Back soon'}
        </Txt>
        <Txt variant="body" color={colors.textMuted} center>
          {update
            ? `This version (${APP_VERSION}) no longer works. Install the latest REBU to continue.`
            : config?.settings?.maintenanceMessage ||
              'REBU is getting an upgrade. We’ll be back shortly.'}
        </Txt>
      </View>
      <View style={styles.actions}>
        {update ? (
          <Button
            title="Update now"
            onPress={() =>
              Linking.openURL(STORE).catch(() =>
                Linking.openURL(STORE_WEB).catch(() => {}),
              )
            }
          />
        ) : null}
        <Button
          title="Check again"
          variant={update ? 'ghost' : undefined}
          onPress={reloadConfig}
        />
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
