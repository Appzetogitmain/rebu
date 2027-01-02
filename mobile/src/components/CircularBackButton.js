import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ChevronLeft } from 'lucide-react-native';
import { bloom, bloomShadow, space } from '../theme';

/**
 * The floating back button: a 40px translucent disc with a 44px touch target
 * around it. No app bar, no title — it sits straight on the gradient.
 */
export default function CircularBackButton({ onPress, style }) {
  const nav = useNavigation();
  const goBack = onPress || (() => nav.canGoBack() && nav.goBack());

  return (
    <Pressable
      onPress={goBack}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={({ pressed }) => [styles.target, style, pressed && styles.pressed]}
    >
      <View style={styles.disc}>
        <ChevronLeft size={22} color="#15131E" strokeWidth={2.4} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: space[4] - 2,
  },
  pressed: { opacity: 0.7, transform: [{ scale: 0.94 }] },
  disc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: bloom.backButton,
    borderWidth: 1,
    borderColor: bloom.backButtonBorder,
    ...bloomShadow.button,
  },
});
