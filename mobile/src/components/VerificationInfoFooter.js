import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';
import { bloom, fonts, space } from '../theme';
import Txt from './Txt';

/** The small print under the cards, straight on the gradient. */
export default function VerificationInfoFooter({ children, style }) {
  return (
    <View style={[styles.row, style]}>
      <ShieldCheck
        size={22}
        color={bloom.purple}
        strokeWidth={1.8}
        style={styles.icon}
      />
      <Txt style={styles.text}>{children}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: space[5] + 2,
  },
  icon: { marginTop: 1 },
  text: {
    flex: 1,
    marginLeft: space[3],
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: bloom.textSecondary,
  },
});
