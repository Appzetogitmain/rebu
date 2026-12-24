import React from 'react';
import { ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useFrame } from '../navigation/headerSlots';
import useKeyboardHeight from '../utils/useKeyboardHeight';

/** Page wrapper handling safe areas, background and optional scrolling. */
export default function Screen({
  children,
  scroll = false,
  edges = ['top'],
  bg = colors.background,
  dark = false,
  contentStyle,
  style,
  footer,
  // Pages with a bottom button keep it above the keyboard.
  avoidKeyboard = !!footer,
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight(avoidKeyboard);
  // A shared header/top bar above this screen already covers the status bar.
  const covered = useFrame()?.headerShown;
  const pad = {
    paddingTop: edges.includes('top') && !covered ? insets.top : 0,
    paddingBottom: Math.max(
      edges.includes('bottom') ? insets.bottom : 0,
      keyboard,
    ),
  };
  return (
    <View style={[styles.root, { backgroundColor: bg }, pad, style]}>
      <StatusBar
        barStyle={dark ? 'light-content' : 'dark-content'}
        translucent
        backgroundColor="transparent"
      />
      {scroll ? (
        <ScrollView
          style={styles.root}
          contentContainerStyle={[styles.content, contentStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.root, contentStyle]}>{children}</View>
      )}
      {/* Breathing room under bottom buttons so they never sit on the nav bar. */}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: 32 },
  footer: {
    paddingBottom: 24,
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
