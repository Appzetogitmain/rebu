import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { bloom, bloomShadow, fonts, space } from '../theme';
import { hapticLight } from '../utils/haptics';
import Txt from './Txt';
import RoleFeatureRow from './RoleFeatureRow';
import usePressMotion from './usePressMotion';
import useReducedMotion from './useReducedMotion';

/**
 * One choice on the "how do you want to join" screen: a floating white card
 * with a glossy illustration, a title and subtitle, a chevron, then a rule and
 * two lines of small print. The whole card is the button — there is no CTA.
 */
export default function RoleSelectionCard({
  art,
  artTint,
  chevronTint,
  chevronColor,
  title,
  subtitle,
  features,
  onPress,
  disabled,
  delay = 0,
  accessibilityHint,
}) {
  const motion = usePressMotion(0.98);
  const reduced = useReducedMotion();
  const enter = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      enter.setValue(1);
      return;
    }
    Animated.timing(enter, {
      toValue: 1,
      duration: 360,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [enter, reduced, delay]);

  const entrance = reduced
    ? null
    : {
        opacity: enter,
        transform: [
          {
            translateY: enter.interpolate({
              inputRange: [0, 1],
              outputRange: [14, 0],
            }),
          },
        ],
      };

  const press = () => {
    hapticLight();
    onPress?.();
  };

  return (
    <Animated.View style={entrance}>
      <Pressable
        onPress={disabled ? undefined : press}
        onPressIn={disabled ? undefined : motion.onPressIn}
        onPressOut={disabled ? undefined : motion.onPressOut}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${subtitle}`}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: !!disabled }}
      >
        {({ pressed }) => (
          <Animated.View
            style={[
              styles.card,
              pressed && !disabled && styles.pressed,
              disabled && styles.disabled,
              motion.style,
            ]}
          >
            <View style={styles.head}>
              <View style={[styles.art, { backgroundColor: artTint }]}>
                {art}
              </View>
              <View style={styles.headText}>
                <Txt style={styles.title}>{title}</Txt>
                <Txt style={styles.subtitle}>{subtitle}</Txt>
              </View>
              <View style={[styles.chevron, { backgroundColor: chevronTint }]}>
                <ChevronRight
                  size={18}
                  color={chevronColor}
                  strokeWidth={2.6}
                />
              </View>
            </View>

            <View style={styles.rule} />

            <View style={styles.features}>
              {features.map(f => (
                <RoleFeatureRow key={f.text} icon={f.icon} text={f.text} />
              ))}
            </View>
          </Animated.View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: bloom.card,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: bloom.border,
    padding: space[4],
    ...bloomShadow.card,
  },
  pressed: { backgroundColor: bloom.cardPressed },
  disabled: { opacity: 0.5 },

  head: { flexDirection: 'row', alignItems: 'center' },
  art: {
    width: 56,
    height: 56,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headText: { flex: 1, marginHorizontal: space[3] },
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
    color: bloom.text,
  },
  subtitle: {
    marginTop: 2,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: bloom.textSecondary,
  },
  chevron: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  rule: {
    height: 1,
    backgroundColor: bloom.divider,
    marginVertical: space[3] + 2,
  },
  features: { gap: space[3] - 2 },
});
