import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** True when the phone is set to cut animation down. */
export default function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      v => alive && setReduced(!!v),
    );
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      v => alive && setReduced(!!v),
    );
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}
