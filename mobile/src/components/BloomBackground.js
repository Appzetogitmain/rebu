import React from 'react';
import { StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { bloom } from '../theme';

/**
 * The pastel wash the signup screens sit on: blush at the top easing into
 * lavender, with a wide diffused pink glow behind the verification badge.
 * It fills its parent, so it reaches under the status bar.
 */
export default function BloomBackground({ glowTop = 0, glowHeight = 380 }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={[bloom.bgTop, '#FBEFFC', bloom.bgBottom]}
        locations={[0, 0.45, 1]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Svg
        style={[styles.glow, { top: glowTop, height: glowHeight }]}
        width="100%"
        height={glowHeight}
      >
        <Defs>
          <RadialGradient id="bloom-glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={bloom.glow} stopOpacity="0.85" />
            <Stop offset="0.55" stopColor={bloom.glow} stopOpacity="0.35" />
            <Stop offset="1" stopColor={bloom.glow} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#bloom-glow)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', left: 0, right: 0 },
});
