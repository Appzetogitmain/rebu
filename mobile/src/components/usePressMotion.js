import { useRef } from 'react';
import { Animated, Easing } from 'react-native';
import useReducedMotion from './useReducedMotion';

/**
 * A very small press animation for cards: a 1.5% scale dip over ~150ms.
 * Returns no transform when the phone asks for less motion, so the press
 * still reads (through the pressed background) without anything moving.
 */
export default function usePressMotion(to = 0.985, duration = 150) {
  const scale = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();

  const run = pressed => {
    if (reduced) return;
    Animated.timing(scale, {
      toValue: pressed ? to : 1,
      duration,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  return {
    style: reduced ? null : { transform: [{ scale }] },
    onPressIn: () => run(true),
    onPressOut: () => run(false),
  };
}
