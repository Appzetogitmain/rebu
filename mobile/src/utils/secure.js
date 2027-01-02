import { useCallback } from 'react';
import { NativeModules } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useApp } from '../context/AppContext';
import { featureOn } from './appSettings';

const { SecureScreen } = NativeModules;

/**
 * Blocks screenshots and screen recording while the calling screen is focused
 * (Android FLAG_SECURE). Use on every screen showing private content.
 * Admins can switch it off (App settings → Safety & moderation). Debug builds skip it so these screens can be screenshotted while testing.
 */
export function useSecureScreen() {
  const { config } = useApp();
  const on = featureOn(config, 'screenshotBlock');
  useFocusEffect(
    useCallback(() => {
      if (__DEV__ || !on) return;
      SecureScreen?.enable();
      return () => SecureScreen?.disable();
    }, [on]),
  );
}
