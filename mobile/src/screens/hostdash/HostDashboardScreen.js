// Host Dashboard: everything a host needs, in one place. The header shows who
// she is (Host ID, level, status, balance); below it every section the client
// listed opens its own page.
import React, { useCallback } from 'react';
import {
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarClock,
  HandCoins,
  Headphones,
  LogOut,
  MessageCircle,
  Phone,
  Radio,
  ReceiptText,
  Share2,
  ShieldCheck,
  Star,
  UserPlus,
  UserRound,
  Video,
} from 'lucide-react-native';
import { colors, fonts, radius, spacing } from '../../theme';
import { useApp } from '../../context/AppContext';
import Txt from '../../components/Txt';
import Header from '../../components/Header';
import { hapticLight } from '../../utils/haptics';
import { count, rupees, useDash } from './kit';

// The client's 20 sections, in their order. Each carries its own accent so the
// grid reads as a colourful menu instead of a wall of pink.
export const SECTIONS = [
  {
    n: 1,
    key: 'DashProfile',
    title: 'My Profile',
    icon: UserRound,
    tint: '#D81B60',
  },
  {
    n: 2,
    key: 'DashAudio',
    title: 'Audio Calls',
    icon: Phone,
    tint: '#2E8BF0',
  },
  {
    n: 3,
    key: 'DashVideo',
    title: 'Video Calls',
    icon: Video,
    tint: '#7C3AED',
  },
  {
    n: 4,
    key: 'DashLive',
    title: 'Live Streaming',
    icon: Radio,
    tint: '#FF3B5C',
  },
  {
    n: 7,
    key: 'DashTransactions',
    title: 'Transactions',
    icon: ReceiptText,
    tint: '#0E9F6E',
  },
  {
    n: 8,
    key: 'DashWithdrawals',
    title: 'Withdrawals',
    icon: HandCoins,
    tint: '#F5A300',
  },
  {
    n: 9,
    key: 'DashAgency',
    title: 'Agency',
    icon: Building2,
    tint: '#5B2A86',
  },
  {
    n: 12,
    key: 'DashHelp',
    title: 'Help & Support',
    icon: Headphones,
    tint: '#00A6C0',
  },
  {
    n: 14,
    key: 'DashStatus',
    title: 'Account Status',
    icon: ShieldCheck,
    tint: '#1E9E5A',
  },
  {
    n: 15,
    key: 'DashPerformance',
    title: 'Performance Report',
    icon: BarChart3,
    tint: '#F2663C',
  },
  {
    n: 16,
    key: 'DashChat',
    title: 'Chat & Messages',
    icon: MessageCircle,
    tint: '#14B8A6',
  },
  {
    n: 17,
    key: 'DashAvailability',
    title: 'Availability & Schedule',
    icon: CalendarClock,
    tint: '#6366F1',
  },
  {
    n: 18,
    key: 'DashReferral',
    title: 'Invite & Refer',
    icon: UserPlus,
    tint: '#EC4899',
  },
  {
    n: 19,
    key: 'DashRules',
    title: 'Rules & Guidelines',
    icon: BookOpen,
    tint: '#8B5CF6',
  },
];

// A tile's accent, at three strengths: icon chip, card wash, hairline border.
const CHIP = '1F';
const WASH = '0A';
const EDGE = '33';
// The last row can be short; invisible fillers keep the tiles left-aligned
// instead of letting space-between tear a hole in the middle.
const FILLERS = Array.from(
  { length: (3 - (SECTIONS.length % 3)) % 3 },
  (_, i) => `filler-${i}`,
);

export default function HostDashboardScreen({ inTab }) {
  const navigation = useNavigation();
  const { hostAvail, signOut } = useApp();
  const res = useDash('/host/dash/overview');
  const o = res.data;
  // Fresh numbers whenever she comes back to the dashboard.
  useFocusEffect(
    useCallback(() => {
      res.reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  const online = hostAvail.video || hostAvail.voice;
  const go = key => {
    hapticLight();
    navigation.navigate(key);
  };

  return (
    <>
      {!inTab ? <Header title="Host Dashboard" /> : null}
      <ScrollView
        style={[styles.root, inTab && styles.inTab]}
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={res.loading && !!o}
            onRefresh={res.reload}
          />
        }
      >
        <View style={styles.hero}>
          {o?.cover ? (
            <Image source={{ uri: o.cover }} style={styles.cover} />
          ) : (
            <View style={[styles.cover, styles.coverEmpty]} />
          )}
          <View style={styles.heroBody}>
            <Image
              source={o?.photo ? { uri: o.photo } : undefined}
              style={styles.avatar}
            />
            <View style={styles.flex}>
              <Txt style={styles.name} numberOfLines={1}>
                {o?.name || ' '}
              </Txt>
              <Pressable
                style={styles.idRow}
                onPress={() => {
                  if (!o) return;
                  hapticLight();
                  Share.share({ message: `My REBU Host ID: ${o.hostId}` });
                }}
                hitSlop={6}
              >
                <Txt style={styles.hostId}>Host ID: {o?.hostId || '—'}</Txt>
                <Share2 size={13} color={colors.textMuted} />
              </Pressable>
              <View style={styles.badges}>
                <View
                  style={[styles.pill, online ? styles.pillOn : styles.pillOff]}
                >
                  <View style={[styles.dot, online && styles.dotOn]} />
                  <Txt style={styles.pillText}>
                    {online
                      ? hostAvail.video && hostAvail.voice
                        ? 'Online · audio & video'
                        : hostAvail.video
                          ? 'Online · video'
                          : 'Online · audio'
                      : 'Offline'}
                  </Txt>
                </View>
                {o?.category ? (
                  <View
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          (o.category.color || colors.secondary) + '22',
                      },
                    ]}
                  >
                    <Txt
                      style={[
                        styles.pillText,
                        { color: o.category.color || colors.secondary },
                      ]}
                    >
                      {o.category.name} · Lv {o.level}
                    </Txt>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
          <View style={styles.statsRow}>
            <Stat label="Rating" value={o ? `${o.rating}` : '—'} icon={Star} />
            <Stat label="Followers" value={o ? count(o.followers) : '—'} />
          </View>
          <Pressable style={styles.money} onPress={() => go('DashWallet')}>
            <View style={styles.flex}>
              <Txt style={styles.moneyLabel}>Available balance</Txt>
              <Txt style={styles.moneyValue}>
                {o ? rupees(o.balance.available) : '—'}
              </Txt>
            </View>
            <View style={styles.flexEnd}>
              <Txt style={styles.moneyLabel}>Today</Txt>
              <Txt style={styles.moneyToday}>
                {o ? rupees(o.today.net) : '—'}
              </Txt>
            </View>
          </Pressable>
          {res.error && !o ? <Txt style={styles.error}>{res.error}</Txt> : null}
        </View>

        <View style={styles.grid}>
          {SECTIONS.map(s => (
            <Pressable
              key={s.key}
              onPress={() => go(s.key)}
              style={({ pressed }) => [
                styles.tile,
                {
                  backgroundColor: s.tint + WASH,
                  borderColor: s.tint + EDGE,
                },
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[styles.tileIcon, { backgroundColor: s.tint + CHIP }]}
              >
                <s.icon size={21} color={s.tint} />
              </View>
              <Txt style={styles.tileTitle} numberOfLines={2}>
                {s.title}
              </Txt>
            </Pressable>
          ))}
          {FILLERS.map(k => (
            <View key={k} style={styles.filler} pointerEvents="none" />
          ))}
        </View>

        <Pressable
          onPress={() => {
            hapticLight();
            Alert.alert(
              'Log out?',
              'You’ll go offline and stop receiving calls.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Log out', style: 'destructive', onPress: signOut },
              ],
            );
          }}
          style={({ pressed }) => [styles.logout, pressed && styles.pressed]}
        >
          <LogOut size={18} color={colors.danger} />
          <Txt style={styles.logoutText}>Log out</Txt>
        </Pressable>
      </ScrollView>
    </>
  );
}

function Stat({ label, value, icon: Icon }) {
  return (
    <View style={styles.stat}>
      <View style={styles.statValueRow}>
        {Icon ? (
          <Icon size={14} color={colors.coin} fill={colors.coin} />
        ) : null}
        <Txt style={styles.statValue}>{value}</Txt>
      </View>
      <Txt style={styles.statLabel}>{label}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  inTab: {},
  body: { padding: spacing.md, paddingBottom: 30, gap: 14 },
  pageTitle: { fontFamily: fonts.extrabold, fontSize: 22, color: colors.text },
  flex: { flex: 1 },
  flexEnd: { alignItems: 'flex-end' },
  hero: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  cover: { height: 86, width: '100%' },
  coverEmpty: { backgroundColor: '#FCE8EF' },
  heroBody: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 14,
    marginTop: -30,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 3,
    borderColor: colors.surface,
    backgroundColor: colors.surfaceMuted,
  },
  name: {
    fontFamily: fonts.extrabold,
    fontSize: 18,
    color: colors.text,
    marginTop: 32,
  },
  idRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  hostId: { fontFamily: fonts.semibold, fontSize: 13, color: colors.textMuted },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: 12,
  },
  pillOn: { backgroundColor: '#E6F7EE' },
  pillOff: { backgroundColor: colors.surfaceMuted },
  pillText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.text },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.textFaint,
  },
  dotOn: { backgroundColor: colors.online },
  statsRow: {
    flexDirection: 'row',
    marginTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
  },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  statValueRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statValue: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.text },
  statLabel: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textMuted,
  },
  money: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.secondary,
    padding: 14,
  },
  moneyLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    color: 'rgba(255,255,255,0.75)',
  },
  moneyValue: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.white,
  },
  moneyToday: { fontFamily: fonts.bold, fontSize: 16, color: colors.white },
  error: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    color: colors.danger,
    padding: 12,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  tile: {
    width: '31.5%',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 8,
    minHeight: 96,
  },
  // Keeps the short last row left-aligned; draws nothing.
  filler: { width: '31.5%' },
  pressed: { opacity: 0.6 },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: '#FCE8EF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.text,
    textAlign: 'center',
  },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
  },
  logoutText: {
    fontFamily: fonts.bold,
    fontSize: 14.5,
    color: colors.danger,
  },
});
