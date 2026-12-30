// Shared pieces for the Host Dashboard pages: data loading, layout, stat tiles,
// range tabs and rows. Flat REBU look (white cards on the lavender background).
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { colors, fonts, radius, spacing } from '../../theme';
import { get } from '../../api/client';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import Segmented from '../../components/Segmented';

/** GET a dashboard path; reloads when `path` changes. */
export function useDash(path) {
  const [state, set] = useState({ data: null, error: null, loading: true });
  const load = useCallback(async () => {
    if (!path) return;
    set(s => ({ ...s, loading: true, error: null }));
    try {
      const data = await get(path);
      set({ data, error: null, loading: false });
    } catch (e) {
      set(s => ({ ...s, error: e.message || 'Couldn’t load', loading: false }));
    }
  }, [path]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

export const rupees = n => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const s = Math.abs(v).toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${v < 0 ? '−' : ''}₹${s}`;
};
/** "1 gift", "3 gifts" */
export const plural = (n, word, many = `${word}s`) =>
  `${count(n)} ${Number(n) === 1 ? word : many}`;
export const count = n => (Number(n) || 0).toLocaleString('en-IN');
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
export const dateTime = d => {
  if (!d) return '';
  const x = new Date(d);
  const h = x.getHours();
  return `${x.getDate()} ${MONTHS[x.getMonth()]} ${x.getFullYear()}, ${
    ((h + 11) % 12) + 1
  }:${String(x.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
export const dateOnly = d => {
  if (!d) return '—';
  const x = new Date(d);
  return `${x.getDate()} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
};
export const duration = secs => {
  const s = Math.round(Number(secs) || 0);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

export const RANGES = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: '7 Days' },
];

/** A dashboard page: header + pull-to-refresh scroll + loading / error states. */
export function Page({ title, subtitle, res, children, right }) {
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={title} subtitle={subtitle} right={right} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          res ? (
            <RefreshControl
              refreshing={!!res.loading && !!res.data}
              onRefresh={res.reload}
            />
          ) : undefined
        }
      >
        {res && !res.data && res.loading ? (
          <ActivityIndicator style={styles.loading} color={colors.primary} />
        ) : res && !res.data && res.error ? (
          <View style={styles.errorBox}>
            <Txt style={styles.errorText}>{res.error}</Txt>
            <Pressable onPress={res.reload}>
              <Txt style={styles.retry}>Try again</Txt>
            </Pressable>
          </View>
        ) : (
          children
        )}
      </ScrollView>
    </Screen>
  );
}

export function Card({ title, children, style, right }) {
  return (
    <View style={[styles.card, style]}>
      {title ? (
        <View style={styles.cardHead}>
          <Txt style={styles.cardTitle}>{title}</Txt>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Grid of number tiles: items = [{ label, value, sub, tone }] */
/** Soft tints, cycled over the tiles so a grid reads light and vibrant. */
export const TINTS = [
  { bg: '#FCE8EF', border: '#F6CFDE', ink: '#C2185B' }, // raspberry
  { bg: '#E6F4EA', border: '#CDE8D6', ink: '#1E7A46' }, // green
  { bg: '#EAF1FD', border: '#D4E2FA', ink: '#2456B8' }, // blue
  { bg: '#FFF4E0', border: '#FBE4BC', ink: '#A96A00' }, // amber
  { bg: '#F0EAFB', border: '#E0D5F5', ink: '#5B2A86' }, // violet
  { bg: '#E6F6F7', border: '#CCEAEC', ink: '#10717A' }, // teal
];

export function Stats({ items, cols = 2 }) {
  return (
    <View style={styles.grid}>
      {items.map((s, i) => {
        const t = TINTS[(s.tint ?? i) % TINTS.length];
        return (
          <View
            key={s.label}
            style={[
              styles.tile,
              { width: cols === 3 ? '31.5%' : '48.5%' },
              { backgroundColor: t.bg, borderColor: t.border },
            ]}
          >
            <Txt style={styles.tileLabel}>{s.label}</Txt>
            <Txt
              style={[
                styles.tileValue,
                { color: t.ink },
                s.tone === 'good' && styles.good,
                s.tone === 'bad' && styles.bad,
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {s.value}
            </Txt>
            {s.sub ? <Txt style={styles.tileSub}>{s.sub}</Txt> : null}
          </View>
        );
      })}
    </View>
  );
}

export function Tabs({ options = RANGES, value, onChange, style }) {
  return (
    <Segmented
      options={options}
      value={value}
      onChange={onChange}
      style={[styles.tabs, style]}
    />
  );
}

/** Label on the left, value on the right. */
export function Line({ label, value, last, strong }) {
  return (
    <View style={[styles.line, !last && styles.lineBorder]}>
      <Txt style={styles.lineLabel}>{label}</Txt>
      <Txt
        style={[styles.lineValue, strong && styles.strong]}
        numberOfLines={2}
      >
        {value === null || value === undefined || value === '' ? '—' : value}
      </Txt>
    </View>
  );
}

/** Tappable row with an icon (links to other pages). */
export function LinkRow({ icon: Icon, title, subtitle, onPress, last, right }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.link,
        !last && styles.lineBorder,
        pressed && styles.pressed,
      ]}
    >
      {Icon ? (
        <View style={styles.linkIcon}>
          <Icon size={18} color={colors.primary} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <Txt style={styles.linkTitle}>{title}</Txt>
        {subtitle ? <Txt style={styles.linkSub}>{subtitle}</Txt> : null}
      </View>
      {right || <ChevronRight size={18} color={colors.textFaint} />}
    </Pressable>
  );
}

export function Empty({ text }) {
  return <Txt style={styles.empty}>{text}</Txt>;
}

/** "Load more" for paged lists: { items, page, pages } → appends. */
export function usePaged(base) {
  const [pages, setPages] = useState({
    items: [],
    page: 0,
    pages: 1,
    loading: false,
    error: null,
    extra: null,
  });
  const load = useCallback(
    async (page = 1) => {
      if (!base) return;
      setPages(p => ({ ...p, loading: true, error: null }));
      try {
        const r = await get(
          `${base}${base.includes('?') ? '&' : '?'}page=${page}&limit=20`,
        );
        setPages(p => ({
          items: page === 1 ? r.items : [...p.items, ...r.items],
          page: r.page || page,
          pages: r.pages || 1,
          loading: false,
          error: null,
          extra: r,
        }));
      } catch (e) {
        setPages(p => ({ ...p, loading: false, error: e.message }));
      }
    },
    [base],
  );
  useEffect(() => {
    load(1);
  }, [load]);
  return {
    ...pages,
    more: () =>
      pages.page < pages.pages && !pages.loading && load(pages.page + 1),
    reload: () => load(1),
  };
}

export function MoreButton({ list }) {
  if (list.page >= list.pages) return null;
  return (
    <Pressable onPress={list.more} style={styles.more}>
      {list.loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <Txt style={styles.moreText}>Load more</Txt>
      )}
    </Pressable>
  );
}

export const kit = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  muted: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.textMuted },
  strong: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.text },
  plus: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.success },
  minus: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.danger },
  note: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    color: colors.textMuted,
    lineHeight: 18,
  },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: spacing.md, paddingBottom: 40, gap: 12 },
  loading: { marginTop: 60 },
  errorBox: { alignItems: 'center', marginTop: 60, gap: 10 },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
  },
  retry: { fontFamily: fonts.bold, fontSize: 14, color: colors.primary },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  cardTitle: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.text },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  tile: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  tileLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.ink,
  },
  tileValue: {
    fontFamily: fonts.extrabold,
    fontSize: 19,
    color: colors.text,
    marginTop: 2,
  },
  tileSub: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textFaint,
    marginTop: 2,
  },
  good: { color: colors.success },
  bad: { color: colors.danger },
  tabs: { marginBottom: 2 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
  },
  lineBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  lineLabel: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 13.5,
    color: colors.textMuted,
  },
  lineValue: {
    maxWidth: '60%',
    textAlign: 'right',
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.text,
  },
  strong: { fontFamily: fonts.extrabold },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  pressed: { opacity: 0.6 },
  linkIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FCE8EF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkTitle: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text },
  linkSub: {
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 1,
  },
  empty: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 18,
  },
  more: { alignItems: 'center', paddingVertical: 12 },
  moreText: { fontFamily: fonts.bold, fontSize: 14, color: colors.primary },
});
