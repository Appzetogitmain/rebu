import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import VerificationSeal from './art/VerificationSeal';
import useReducedMotion from './useReducedMotion';

/**
 * The seal with its entrance: it scales up from 0.85 and fades in over half a
 * second, once. Nothing moves when the phone asks for less motion.
 */
export default function VerificationBadge({ size = 104, style }) {
  const reduced = useReducedMotion();
  const enter = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      enter.setValue(1);
      return;
    }
    Animated.timing(enter, {
      toValue: 1,
      duration: 460,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [enter, reduced]);

  return (
    <Animated.View
      style={[
        styles.wrap,
        style,
        {
          opacity: enter,
          transform: [
            {
              scale: enter.interpolate({
                inputRange: [0, 1],
                outputRange: [0.85, 1],
              }),
            },
          ],
        },
      ]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Verified"
    >
      {/* The artwork is square; the box keeps it from stretching. */}
      <View style={{ width: size, height: size }}>
        <VerificationSeal size={size} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
});
