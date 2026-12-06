// Bottom panel for live camera effects: Beauty · Filters · Stickers.
// Compact and see-through, so the host watches the camera while choosing.
import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ban, Moon, RotateCcw, Sparkles, X } from 'lucide-react-native';
import { colors, fonts } from '../theme';
import Txt from './Txt';
import { hapticLight } from '../utils/haptics';
import { BEAUTY, FILTERS, LEVELS, STICKERS } from '../media/effects';

const TABS = ['Beauty', 'Filters', 'Stickers'];

export default function EffectsPanel({ visible, onClose, fx }) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState('Beauty');
  if (!visible) return null;
  const { effects } = fx;
  const tap = fn => () => {
    hapticLight();
    fn();
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={styles.flex} onPress={onClose} />
      <View style={[styles.panel, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.head}>
          {TABS.map(t => (
            <Pressable key={t} onPress={() => setTab(t)} hitSlop={6}>
              <Txt style={[styles.tab, tab === t && styles.tabOn]}>{t}</Txt>
              <View style={[styles.tabBar, tab === t && styles.tabBarOn]} />
            </Pressable>
          ))}
          <View style={styles.flex} />
          <Pressable style={styles.reset} onPress={tap(fx.reset)} hitSlop={6}>
            <RotateCcw size={15} color="rgba(255,255,255,0.8)" />
            <Txt style={styles.resetText}>Reset</Txt>
          </Pressable>
          <Pressable onPress={onClose} hitSlop={8}>
            <X size={22} color={colors.white} />
          </Pressable>
        </View>

        {!fx.ready ? (
          <Txt style={styles.note}>Effects turn on as soon as your live connects.</Txt>
        ) : null}

        {tab === 'Beauty' ? (
          <View style={styles.body}>
            <View style={styles.chips}>
              <Pressable style={styles.chip} onPress={tap(fx.naturalBeauty)}>
                <Sparkles size={15} color={colors.white} />
                <Txt style={styles.chipText}>Natural look</Txt>
              </Pressable>
              <Pressable
                style={[styles.chip, effects.lowLight && styles.chipOn]}
                onPress={tap(() => fx.setLowLight(!effects.lowLight))}
              >
                <Moon size={15} color={colors.white} />
                <Txt style={styles.chipText}>
                  Low light {effects.lowLight ? 'on' : 'off'}
                </Txt>
              </Pressable>
            </View>
            {BEAUTY.map(b => {
              const v = effects.beauty[b.key] || 0;
              return (
                <View key={b.key} style={styles.row}>
                  <Txt style={styles.rowLabel}>{b.label}</Txt>
                  <View style={styles.levels}>
                    {Array.from({ length: LEVELS + 1 }, (_, i) => (
                      <Pressable
                        key={i}
                        style={styles.levelHit}
                        onPress={tap(() => fx.setBeauty(b.key, i))}
                        hitSlop={4}
                      >
                        <View
                          style={[
                            styles.level,
                            i === 0 && styles.levelZero,
                            i > 0 && i <= v && styles.levelOn,
                            i === 0 && v === 0 && styles.levelZeroOn,
                          ]}
                        />
                      </Pressable>
                    ))}
                  </View>
                  <Txt style={styles.rowValue}>{v ? v : 'Off'}</Txt>
                </View>
              );
            })}
          </View>
        ) : tab === 'Filters' ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filters}
          >
            {FILTERS.map(f => {
              const on = effects.filter === f.key;
              return (
                <Pressable
                  key={f.label}
                  style={styles.filter}
                  onPress={tap(() => fx.setFilter(f.key))}
                >
                  <View style={[styles.swatchRing, on && styles.ringOn]}>
                    <LinearGradient colors={f.swatch} style={styles.swatch} />
                  </View>
                  <Txt style={[styles.itemText, on && styles.itemTextOn]}>
                    {f.label}
                  </Txt>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <View style={styles.stickers}>
            <Pressable
              style={styles.sticker}
              onPress={tap(() => fx.setSticker(null))}
            >
              <View style={[styles.stickerBox, !effects.sticker && styles.ringOn]}>
                <Ban size={26} color="rgba(255,255,255,0.8)" />
              </View>
              <Txt style={[styles.itemText, !effects.sticker && styles.itemTextOn]}>
                None
              </Txt>
            </Pressable>
            {STICKERS.map(s => {
              const on = effects.sticker === s.key;
              return (
                <Pressable
                  key={s.key}
                  style={styles.sticker}
                  onPress={tap(() => fx.setSticker(s.key))}
                >
                  <View style={[styles.stickerBox, on && styles.ringOn]}>
                    <Image source={s.thumb} style={styles.stickerImg} resizeMode="contain" />
                  </View>
                  <Txt style={[styles.itemText, on && styles.itemTextOn]} numberOfLines={1}>
                    {s.label}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        )}

        <Txt style={styles.foot}>
          {tab === 'Stickers'
            ? 'Stickers follow your face. Keep your face in view.'
            : 'Your viewers see these effects too.'}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: {
    backgroundColor: 'rgba(14,14,20,0.96)',
    minHeight: 330,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 14,
    paddingHorizontal: 16,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  tab: { fontFamily: fonts.semibold, fontSize: 15, color: 'rgba(255,255,255,0.55)' },
  tabOn: { fontFamily: fonts.bold, color: colors.white },
  tabBar: { height: 3, borderRadius: 2, marginTop: 5, backgroundColor: 'transparent' },
  tabBarOn: { backgroundColor: colors.primary },
  reset: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  resetText: { fontFamily: fonts.semibold, fontSize: 13, color: 'rgba(255,255,255,0.8)' },
  note: {
    marginTop: 10,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    color: '#FFE08A',
  },
  body: { marginTop: 14, gap: 12 },
  chips: { flexDirection: 'row', gap: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  chipOn: { backgroundColor: colors.primary },
  chipText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.white },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowLabel: { width: 78, fontFamily: fonts.semibold, fontSize: 13.5, color: colors.white },
  levels: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  levelHit: { flex: 1, height: 26, justifyContent: 'center' },
  level: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.18)' },
  levelOn: { backgroundColor: colors.primary },
  levelZero: {
    height: 14,
    width: 14,
    borderRadius: 7,
    alignSelf: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'transparent',
  },
  levelZeroOn: { borderColor: colors.white },
  rowValue: {
    width: 30,
    textAlign: 'right',
    fontFamily: fonts.bold,
    fontSize: 13,
    color: 'rgba(255,255,255,0.8)',
  },
  filters: { gap: 14, paddingVertical: 16 },
  filter: { alignItems: 'center', gap: 6, width: 62 },
  swatchRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    padding: 3,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatch: { flex: 1, borderRadius: 30 },
  ringOn: { borderColor: colors.primary },
  itemText: { fontFamily: fonts.semibold, fontSize: 12, color: 'rgba(255,255,255,0.75)' },
  itemTextOn: { color: colors.white, fontFamily: fonts.bold },
  stickers: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 14,
    rowGap: 10,
  },
  sticker: { width: '20%', alignItems: 'center', gap: 4 },
  stickerBox: {
    width: 58,
    height: 58,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickerImg: { width: 46, height: 46 },
  foot: {
    marginTop: 12,
    fontFamily: fonts.medium,
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
    textAlign: 'center',
  },
});
