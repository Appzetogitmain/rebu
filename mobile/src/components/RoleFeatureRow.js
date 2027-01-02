import React from 'react';
import { StyleSheet, View } from 'react-native';
import { bloom, fonts, space } from '../theme';
import Txt from './Txt';

/** One line of small print inside a role card: outline icon, then the text. */
export default function RoleFeatureRow({ icon: Icon, text }) {
  return (
    <View style={styles.row}>
      <Icon
        size={20}
        color={bloom.purple}
        strokeWidth={1.8}
        style={styles.icon}
      />
      <Txt style={styles.text}>{text}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  icon: { marginTop: 1 },
  text: {
    flex: 1,
    marginLeft: space[3],
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: bloom.textBody,
  },
});
