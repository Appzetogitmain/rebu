// Host Dashboard sections 11–15: notifications, help & support, settings & security,
// account status, performance report.
import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import {
  AlertTriangle,
  Ban,
  Bell,
  CircleHelp,
  CreditCard,
  Globe,
  KeyRound,
  LogOut,
  Mail,
  MessageCircle,
  Pencil,
  ShieldCheck,
  Smartphone,
  UserX,
  Wrench,
} from 'lucide-react-native';
import { colors, fonts, radius } from '../../theme';
import { useApp } from '../../context/AppContext';
import { patch, post } from '../../api/client';
import Txt from '../../components/Txt';
import Button from '../../components/Button';
import Sheet from '../../components/Sheet';
import {
  Card,
  Empty,
  Line,
  LinkRow,
  MoreButton,
  Page,
  Stats,
  Tabs,
  count,
  dateOnly,
  dateTime,
  kit,
  plural,
  rupees,
  useDash,
  usePaged,
} from './kit';

// ---- 11. Notification settings --------------------------------------------------------------
const PREFS = [
  [
    'calls',
    'New audio & video call alerts',
    'Ring and alert when someone calls you',
  ],
  ['live', 'Live streaming alerts', 'When people you follow go live'],
  ['gifts', 'New gift notifications', 'When you receive a gift'],
  ['messages', 'New message notifications', 'When someone messages you'],
  [
    'wallet',
    'Wallet & withdrawal updates',
    'Payouts approved, paid or rejected',
  ],
  ['bonus', 'Bonus notifications', 'Rewards, targets and bonuses'],
  ['agency', 'Agency notifications', 'Messages from your agency'],
  ['announcements', 'Admin announcements', 'News and events from REBU'],
];
export function DashNotificationsScreen({ navigation }) {
  const res = useDash('/host/dash/notifications');
  const [prefs, setPrefs] = useState(null);
  const cur = prefs || res.data?.prefs;
  const toggle = async (k, v) => {
    if (k === 'calls' && !v) {
      const ok = await new Promise(r =>
        Alert.alert(
          'Turn off call alerts?',
          'You won’t hear calls when REBU is closed, and may miss paid calls.',
          [
            { text: 'Keep on', style: 'cancel', onPress: () => r(false) },
            { text: 'Turn off', style: 'destructive', onPress: () => r(true) },
          ],
        ),
      );
      if (!ok) return;
    }
    const next = { ...cur, [k]: v };
    setPrefs(next);
    try {
      const r = await patch('/host/dash/notifications', { [k]: v });
      setPrefs(r.prefs);
    } catch (e) {
      setPrefs(cur);
      Alert.alert('Couldn’t save', e.message);
    }
  };
  return (
    <Page title="Notifications" res={res}>
      <Card>
        <LinkRow
          icon={Bell}
          title="All notifications"
          subtitle="Calls, gifts, wallet updates and announcements you received"
          onPress={() => navigation.navigate('Notifications')}
          last
        />
      </Card>
      {cur ? (
        <Card title="Alerts on your phone">
          {PREFS.map(([k, title, sub], i) => (
            <Pressable
              onPress={() => toggle(k, cur[k] === false)}
              key={k}
              style={[styles.toggleRow, i < PREFS.length - 1 && styles.border]}
            >
              <View style={kit.flex}>
                <Txt style={kit.strong}>{title}</Txt>
                <Txt style={kit.muted}>{sub}</Txt>
              </View>
              <Switch
                value={cur[k] !== false}
                onValueChange={v => toggle(k, v)}
                trackColor={{ true: colors.primary }}
                thumbColor={colors.white}
              />
            </Pressable>
          ))}
        </Card>
      ) : null}
      <Txt style={kit.note}>
        Turning an alert off stops it buzzing your phone. It still appears in
        All notifications.
      </Txt>
    </Page>
  );
}

// ---- 12. Help & support --------------------------------------------------------------------
const TOPICS = [
  {
    key: 'Payment issue',
    icon: CreditCard,
    sub: 'Coins, earnings or a payment looks wrong',
  },
  {
    key: 'Withdrawal issue',
    icon: CreditCard,
    sub: 'A withdrawal is late, rejected or wrong',
  },
  {
    key: 'Technical issue',
    icon: Wrench,
    sub: 'Calls, live, the app or your phone',
  },
  {
    key: 'Account issue',
    icon: ShieldCheck,
    sub: 'Login, verification, suspension',
  },
  {
    key: 'Report a problem',
    icon: AlertTriangle,
    sub: 'A user, a call or something unsafe',
  },
  { key: 'Other', icon: CircleHelp, sub: 'Anything else' },
];
const FAQ = [
  [
    'When do I get paid for a call?',
    'Your earnings are added the moment each paid minute ends. You can see them in My Wallet and Transaction history.',
  ],
  [
    'How do withdrawals work?',
    'Add a bank account or UPI ID, then withdraw once your available balance reaches the minimum. The admin checks each request, and once it’s approved the Withdraw screen shows when to expect the money.',
  ],
  [
    'Why is some money pending?',
    'Earnings you reported as wrong are held while the team checks them, and withdrawals being paid show as pending until they’re done.',
  ],
  [
    'How do I go up a level?',
    'Levels go up with the gifts you receive. Higher levels can set higher call prices.',
  ],
  [
    'How do I stop calls for a while?',
    'Use Availability & Schedule: turn off audio or video, or use Do Not Disturb.',
  ],
  [
    'What gets an account suspended?',
    'Nudity, sharing phone numbers or social IDs, asking for money outside REBU, fake calls and harassment. See Rules & Guidelines.',
  ],
];
export function DashHelpScreen() {
  const { config } = useApp();
  const support = config?.settings?.support || {};
  const tickets = usePaged('/reports/support');
  const [topic, setTopic] = useState(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(null);
  const wa = String(support.whatsapp || '').replace(/\D/g, '');
  const send = async () => {
    if (subject.trim().length < 3 || !message.trim()) {
      Alert.alert(
        'Help & support',
        'Add a short subject and describe the problem.',
      );
      return;
    }
    setSending(true);
    try {
      await post('/reports/support', {
        category: topic,
        subject: subject.trim(),
        message: message.trim(),
      });
      setTopic(null);
      setSubject('');
      setMessage('');
      tickets.reload();
      Alert.alert(
        'Sent',
        'Your ticket is with the REBU team. Replies appear in Support ticket history.',
      );
    } catch (e) {
      Alert.alert('Couldn’t send', e.message);
    } finally {
      setSending(false);
    }
  };
  return (
    <Page title="Help & Support" res={{ data: true, reload: tickets.reload }}>
      <Card title="Contact REBU">
        {support.email ? (
          <LinkRow
            icon={Mail}
            title="Email support"
            subtitle={support.email}
            onPress={() => Linking.openURL(`mailto:${support.email}`)}
          />
        ) : null}
        {wa ? (
          <LinkRow
            icon={MessageCircle}
            title="WhatsApp the team"
            subtitle={`+${wa}`}
            onPress={() => Linking.openURL(`https://wa.me/${wa}`)}
          />
        ) : null}
        <Txt style={[kit.note, styles.pad]}>
          {support.hours
            ? `Hours: ${support.hours}`
            : 'We reply as soon as we can.'}
        </Txt>
      </Card>
      <Card title="Submit a complaint">
        {TOPICS.map((t, i) => (
          <LinkRow
            key={t.key}
            icon={t.icon}
            title={t.key}
            subtitle={t.sub}
            onPress={() => setTopic(t.key)}
            last={i === TOPICS.length - 1}
          />
        ))}
      </Card>
      <Card title="Support ticket history">
        {tickets.items.length ? (
          tickets.items.map((t, i) => (
            <View
              key={t.id}
              style={[
                styles.ticket,
                i < tickets.items.length - 1 && styles.border,
              ]}
            >
              <View style={kit.row}>
                <Txt style={[kit.strong, kit.flex]}>{t.subject}</Txt>
                <Txt
                  style={[
                    styles.state,
                    {
                      color:
                        t.status === 'closed' || t.status === 'resolved'
                          ? colors.success
                          : colors.warning,
                    },
                  ]}
                >
                  {t.status}
                </Txt>
              </View>
              <Txt style={kit.muted}>
                {t.category} · {dateTime(t.updatedAt || t.createdAt)} ·{' '}
                {plural((t.messages || []).length, 'message')}
              </Txt>
              {(t.messages || [])
                .filter(m => m.by !== 'user')
                .slice(-1)
                .map(m => (
                  <Txt key={m.at || m.text} style={styles.reply}>
                    REBU: {m.text}
                  </Txt>
                ))}
            </View>
          ))
        ) : (
          <Empty text={tickets.loading ? 'Loading…' : 'No tickets yet.'} />
        )}
        <MoreButton list={tickets} />
      </Card>
      <Card title="FAQ">
        {FAQ.map(([q, a], i) => (
          <Pressable
            key={q}
            onPress={() => setOpen(open === i ? null : i)}
            style={[styles.faq, i < FAQ.length - 1 && styles.border]}
          >
            <Txt style={kit.strong}>{q}</Txt>
            {open === i ? <Txt style={kit.note}>{a}</Txt> : null}
          </Pressable>
        ))}
      </Card>
      <Sheet
        visible={!!topic}
        onClose={() => setTopic(null)}
        title={topic || ''}
      >
        <TextInput
          value={subject}
          onChangeText={setSubject}
          placeholder="Subject"
          placeholderTextColor={colors.textFaint}
          style={styles.input}
          maxLength={140}
        />
        <TextInput
          value={message}
          onChangeText={setMessage}
          placeholder="Tell us what happened (dates, amounts, user names help)"
          placeholderTextColor={colors.textFaint}
          style={[styles.input, styles.area]}
          multiline
          maxLength={4000}
        />
        <Button
          title={sending ? 'Sending…' : 'Send to REBU'}
          onPress={send}
          disabled={sending}
        />
      </Sheet>
    </Page>
  );
}

// ---- 13. Settings & security -------------------------------------------------------------
export function DashSettingsScreen({ navigation }) {
  const { user, signOut } = useApp();
  const phone = user?.phone || user?.server?.phone || '';
  return (
    <Page title="Settings & Security">
      <Card title="Profile">
        <LinkRow
          icon={Pencil}
          title="Edit profile"
          subtitle="Name, photos, bio, languages"
          onPress={() => navigation.navigate('EditProfile')}
        />
        <LinkRow
          icon={Globe}
          title="Language settings"
          subtitle="The languages you speak with users"
          onPress={() => navigation.navigate('EditProfile')}
          last
        />
      </Card>
      <Card title="Login & security">
        <Line label="Mobile number" value={phone ? `+91 ${phone}` : '—'} />
        <Line label="Mobile number verification" value="Verified ✓ (by OTP)" />
        <Line
          label="Login method"
          value="One-time code (OTP) to your mobile"
          last
        />
        <LinkRow
          icon={KeyRound}
          title="Change password"
          subtitle="REBU has no password: every login uses a fresh OTP"
          onPress={() =>
            Alert.alert(
              'No password needed',
              'REBU logs you in with a one-time code sent to your mobile, so there’s no password to change or leak. Never share an OTP with anyone, even someone saying they’re from REBU.',
            )
          }
        />
        <LinkRow
          icon={Smartphone}
          title="Login security tips"
          subtitle="Keep your account safe"
          onPress={() => navigation.navigate('Content', { page: 'safety' })}
          last
        />
      </Card>
      <Card title="Privacy & safety">
        <LinkRow
          icon={ShieldCheck}
          title="Privacy settings"
          subtitle="Screenshot blocking, verification, policies"
          onPress={() => navigation.navigate('Settings')}
        />
        <LinkRow
          icon={Bell}
          title="Notification settings"
          onPress={() => navigation.navigate('DashNotifications')}
        />
        <LinkRow
          icon={Ban}
          title="Blocked users"
          subtitle="People you blocked can’t call or message you"
          onPress={() => navigation.navigate('BlockedUsers')}
        />
        <LinkRow
          icon={UserX}
          title="Report a user"
          subtitle="Open their profile or a chat and tap ⋮ → Report"
          onPress={() =>
            Alert.alert(
              'Report a user',
              'Open the user’s profile, chat or the call screen, tap ⋮ and choose Report. The safety team reviews every report.',
            )
          }
          last
        />
      </Card>
      <Card>
        <LinkRow
          icon={LogOut}
          title="Log out"
          onPress={() =>
            Alert.alert(
              'Log out?',
              'You’ll go offline and stop receiving calls.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Log out', style: 'destructive', onPress: signOut },
              ],
            )
          }
          last
        />
      </Card>
    </Page>
  );
}

// ---- 14. Account status --------------------------------------------------------------------
const STATUS = {
  active: [
    'Active',
    colors.success,
    'Your account is active and you’re online.',
  ],
  inactive: [
    'Inactive (offline)',
    colors.textMuted,
    'Your account is fine; you’re offline, so users can’t call you.',
  ],
  suspended: [
    'Suspended',
    colors.danger,
    'You can’t take calls or go live until the suspension ends.',
  ],
  banned: ['Banned', colors.danger, 'This host account was closed by REBU.'],
};
export function DashStatusScreen() {
  const res = useDash('/host/dash/overview');
  const o = res.data;
  const st = STATUS[o?.status?.account] || STATUS.inactive;
  return (
    <Page title="Account Status" res={res}>
      {o ? (
        <>
          <View style={[styles.statusBox, { borderColor: st[1] }]}>
            <Txt style={[styles.statusTitle, { color: st[1] }]}>{st[0]}</Txt>
            <Txt style={kit.note}>{st[2]}</Txt>
          </View>
          <Card>
            <Line
              label="Account approval"
              value={
                o.status.approved
                  ? `Approved ${dateOnly(o.hostSince)}`
                  : 'Not approved'
              }
            />
            <Line
              label="Verification"
              value={
                o.verified
                  ? 'Profile verified ✓'
                  : o.idCheck
                  ? `ID checked (${o.idCheck.type || 'ID'})`
                  : 'Not verified'
              }
            />
            <Line label="Activation date" value={dateOnly(o.hostSince)} />
            <Line
              label="Restrictions"
              value={
                o.status.account === 'suspended' ||
                o.status.account === 'banned'
                  ? 'Calls, live and withdrawals blocked'
                  : 'None'
              }
            />
            <Line
              label="Suspension details"
              value={
                o.status.reason
                  ? `${o.status.reason}${
                      o.status.suspendedUntil
                        ? ` · until ${dateOnly(o.status.suspendedUntil)}`
                        : ''
                    }`
                  : 'None'
              }
              last
            />
          </Card>
          <Card title={`Warnings (${o.status.warnings.length})`}>
            {o.status.warnings.length ? (
              o.status.warnings.map((w, i) => (
                <View
                  key={i}
                  style={[
                    styles.ticket,
                    i < o.status.warnings.length - 1 && styles.border,
                  ]}
                >
                  <Txt style={kit.strong}>⚠️ {w.message}</Txt>
                  <Txt style={kit.muted}>
                    {w.where} · {dateTime(w.at)}
                  </Txt>
                </View>
              ))
            ) : (
              <Empty text="No warnings. Keep it up!" />
            )}
          </Card>
        </>
      ) : null}
    </Page>
  );
}

// ---- 15. Performance report -------------------------------------------------------------------
export function DashPerformanceScreen() {
  const [period, setPeriod] = useState('week');
  const res = useDash(`/host/dash/performance?period=${period}`);
  const d = res.data;
  const maxE = Math.max(1, ...(d?.series || []).map(x => x.earnings));
  return (
    <Page title="Performance Report" res={res}>
      <Tabs
        options={[
          { key: 'day', label: 'Daily' },
          { key: 'week', label: 'Weekly' },
          { key: 'month', label: 'Monthly' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      {d ? (
        <>
          <Stats
            items={[
              {
                label: 'Total earnings',
                value: rupees(d.totals.earnings),
                tone: 'good',
              },
              { label: 'Call minutes', value: count(d.totals.minutes) },
              { label: 'Audio calls', value: count(d.totals.audioCalls) },
              { label: 'Video calls', value: count(d.totals.videoCalls) },
              {
                label: 'Live sessions',
                value: count(d.totals.lives),
                sub: `${d.totals.liveHours} h live`,
              },
              { label: 'Gifts received', value: count(d.totals.gifts) },
            ]}
          />
          <Card title="Day by day">
            {d.series
              .slice()
              .reverse()
              .map((x, i, a) => (
                <View
                  key={x.date}
                  style={[styles.day, i < a.length - 1 && styles.border]}
                >
                  <Txt style={styles.dayDate}>{x.date.slice(5)}</Txt>
                  <View style={kit.flex}>
                    <View style={styles.dayBar}>
                      <View
                        style={[
                          styles.dayFill,
                          { width: `${(x.earnings / maxE) * 100}%` },
                        ]}
                      />
                    </View>
                    <Txt style={kit.muted}>
                      {plural(x.audioCalls + x.videoCalls, 'call')} ·{' '}
                      {x.minutes} min · {plural(x.lives, 'live')} ·{' '}
                      {plural(x.gifts, 'gift')}
                    </Txt>
                  </View>
                  <Txt style={styles.dayMoney}>{rupees(x.earnings)}</Txt>
                </View>
              ))}
          </Card>
          <Card
            title={
              d.ratingCount
                ? `Rating & reviews · ★ ${d.rating} (${count(d.ratingCount)})`
                : 'Rating & reviews'
            }
          >
            {d.reviews.length ? (
              d.reviews.map((r, i) => (
                <Line
                  key={i}
                  label={`${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}  ${
                    r.from
                  }`}
                  value={`${
                    r.type === 'video' ? 'Video' : 'Audio'
                  } · ${dateOnly(r.at)}`}
                  last={i === d.reviews.length - 1}
                />
              ))
            ) : (
              <Empty text="No ratings yet." />
            )}
          </Card>
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  border: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  pad: { marginTop: 6 },
  ticket: { paddingVertical: 10, gap: 2 },
  state: { fontFamily: fonts.bold, fontSize: 12, textTransform: 'capitalize' },
  reply: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    color: colors.secondary,
    marginTop: 2,
  },
  faq: { paddingVertical: 11, gap: 4 },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.medium,
    fontSize: 15,
    color: colors.text,
    marginBottom: 10,
  },
  area: { minHeight: 110, textAlignVertical: 'top' },
  statusBox: {
    borderWidth: 1.5,
    borderRadius: radius.lg,
    padding: 14,
    backgroundColor: colors.surface,
    gap: 4,
  },
  statusTitle: { fontFamily: fonts.extrabold, fontSize: 20 },
  day: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  dayDate: {
    width: 44,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.textMuted,
  },
  dayBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
    marginBottom: 3,
  },
  dayFill: { height: 8, backgroundColor: colors.primary },
  dayMoney: {
    width: 70,
    textAlign: 'right',
    fontFamily: fonts.bold,
    fontSize: 13.5,
    color: colors.text,
  },
});
