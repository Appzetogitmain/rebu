// Host Dashboard sections 16–20: chat, availability & schedule, invite & refer,
// rules & guidelines, Host ID & account information.
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import {
  BookOpen,
  MessageCircle,
  MessagesSquare,
  Share2,
  ShieldAlert,
  Smile,
  UserPlus,
} from 'lucide-react-native';
import { colors, fonts, radius } from '../../theme';
import { useApp } from '../../context/AppContext';
import { patch } from '../../api/client';
import Txt from '../../components/Txt';
import Button from '../../components/Button';
import Sheet from '../../components/Sheet';
import CallAvailability from '../../components/CallAvailability';
import {
  Card,
  Empty,
  Line,
  LinkRow,
  Page,
  count,
  dateOnly,
  kit,
  rupees,
  useDash,
} from './kit';

// ---- 16. Chat & messages ------------------------------------------------------------------
export function DashChatScreen({ navigation }) {
  const { chatUnread, hostAvail } = useApp();
  const online = hostAvail.video || hostAvail.voice;
  const openChats = () => navigation.navigate('Main', { screen: 'Chats' });
  return (
    <Page title="Chat & Messages">
      <Card>
        <LinkRow
          icon={MessagesSquare}
          title="Inbox · private chats"
          subtitle={
            chatUnread
              ? `${count(chatUnread)} unread`
              : 'All your conversations'
          }
          onPress={openChats}
        />
        <LinkRow
          icon={MessageCircle}
          title="Message requests"
          subtitle="New people who message you appear at the top of your inbox"
          onPress={openChats}
          last
        />
      </Card>
      <Card title="How chat works">
        <Line
          label="Your online status"
          value={online ? 'Online (green dot)' : 'Offline'}
        />
        <Line label="Text messages" value="You earn from every paid message" />
        <Line label="Emoji" value="Supported in every chat" />
        <Line label="Message notifications" value="Notification settings" />
        <Line label="Chat history" value="Kept in each conversation" last />
      </Card>
      <Card>
        <LinkRow
          icon={Smile}
          title="Message notification settings"
          onPress={() => navigation.navigate('DashNotifications')}
        />
        <LinkRow
          icon={ShieldAlert}
          title="Block & report"
          subtitle="In a chat, tap ⋮ to block or report the user"
          onPress={() => navigation.navigate('BlockedUsers')}
          last
        />
      </Card>
    </Page>
  );
}

// ---- 17. Availability & working schedule ------------------------------------------------------
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIMES = Array.from(
  { length: 48 },
  (_, i) =>
    `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
);
const AUTO = [0, 15, 30, 60, 120];
const time12 = t => {
  if (!t) return 'Not set';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${
    h < 12 ? 'AM' : 'PM'
  }`;
};

export function DashAvailabilityScreen() {
  const res = useDash('/host/dash/availability');
  const [a, setA] = useState(null);
  const [sched, setSched] = useState(null);
  const [pick, setPick] = useState(null); // which time field is being chosen
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (res.data) {
      setA(res.data);
      setSched(res.data.schedule);
    }
  }, [res.data]);

  const save = async body => {
    try {
      const r = await patch('/host/dash/availability', body);
      setA(r);
      setSched(r.schedule);
      return true;
    } catch (e) {
      Alert.alert('Couldn’t save', e.message);
      return false;
    }
  };
  const flip = (k, v) => {
    setA(x => ({ ...x, [k]: v }));
    save({ [k]: v });
  };
  const saveSchedule = async () => {
    setSaving(true);
    if (await save({ schedule: sched }))
      Alert.alert(
        'Saved',
        sched.enabled ? 'Your working hours are on.' : 'Working hours are off.',
      );
    setSaving(false);
  };
  const s = sched;
  return (
    <Page title="Availability & Schedule" res={res}>
      <CallAvailability />
      {a ? (
        <>
          <Card title="Status">
            <Toggle
              title="Available for live streaming"
              sub={
                a.disabled?.live
                  ? `Turned off by REBU${
                      a.disabled.reason ? `: ${a.disabled.reason}` : ''
                    }`
                  : 'Shows you can go live; turn off to hide from live invites'
              }
              value={a.liveOn && !a.disabled?.live}
              onChange={v =>
                a.disabled?.live
                  ? Alert.alert(
                      'Turned off by REBU',
                      a.disabled.reason ||
                        'Contact support to turn live streaming back on.',
                    )
                  : flip('liveOn', v)
              }
            />
            <Toggle
              title="Busy mode"
              sub="You stay online but users see “busy” and can’t call"
              value={a.busyMode}
              onChange={v => flip('busyMode', v)}
            />
            <Toggle
              title="Do not disturb"
              sub="No calls and no call alerts, even when online"
              value={a.dnd}
              onChange={v => flip('dnd', v)}
              last
            />
          </Card>
          <Card title="Auto offline">
            <Txt style={kit.note}>
              Go offline automatically when the app has been closed for:
            </Txt>
            <View style={styles.chips}>
              {AUTO.map(m => (
                <Pressable
                  key={m}
                  onPress={() => flip('autoOfflineMins', m)}
                  style={[
                    styles.chip,
                    a.autoOfflineMins === m && styles.chipOn,
                  ]}
                >
                  <Txt
                    style={[
                      styles.chipText,
                      a.autoOfflineMins === m && styles.chipTextOn,
                    ]}
                  >
                    {m ? (m < 60 ? `${m} min` : `${m / 60} h`) : 'Never'}
                  </Txt>
                </Pressable>
              ))}
            </View>
          </Card>
          {s ? (
            <Card title="Working hours & weekly schedule">
              <Toggle
                title="Use working hours"
                sub="REBU puts you online at the start and offline at the end (and during your break)"
                value={s.enabled}
                onChange={v => setSched({ ...s, enabled: v })}
                last={!s.enabled}
              />
              {s.enabled ? (
                <>
                  <Txt style={styles.label}>Working days</Txt>
                  <View style={styles.chips}>
                    {DAYS.map((d, i) => {
                      const on = s.days.includes(i);
                      return (
                        <Pressable
                          key={d}
                          onPress={() =>
                            setSched({
                              ...s,
                              days: on
                                ? s.days.filter(x => x !== i)
                                : [...s.days, i].sort(),
                            })
                          }
                          style={[styles.chip, on && styles.chipOn]}
                        >
                          <Txt
                            style={[styles.chipText, on && styles.chipTextOn]}
                          >
                            {d}
                          </Txt>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={styles.times}>
                    <TimeBox
                      label="Start"
                      value={s.start}
                      onPress={() => setPick('start')}
                    />
                    <TimeBox
                      label="End"
                      value={s.end}
                      onPress={() => setPick('end')}
                    />
                  </View>
                  <Txt style={styles.label}>Break time (optional)</Txt>
                  <View style={styles.times}>
                    <TimeBox
                      label="Break from"
                      value={s.breakStart}
                      onPress={() => setPick('breakStart')}
                    />
                    <TimeBox
                      label="Break to"
                      value={s.breakEnd}
                      onPress={() => setPick('breakEnd')}
                    />
                  </View>
                  {s.breakStart || s.breakEnd ? (
                    <Pressable
                      onPress={() =>
                        setSched({ ...s, breakStart: '', breakEnd: '' })
                      }
                    >
                      <Txt style={styles.clear}>Remove break</Txt>
                    </Pressable>
                  ) : null}
                  <Txt style={styles.label}>
                    Take these calls in working hours
                  </Txt>
                  <View style={styles.chips}>
                    {[
                      ['voice', 'Audio calls'],
                      ['video', 'Video calls'],
                    ].map(([k, l]) => (
                      <Pressable
                        key={k}
                        onPress={() => setSched({ ...s, [k]: !s[k] })}
                        style={[styles.chip, s[k] && styles.chipOn]}
                      >
                        <Txt
                          style={[styles.chipText, s[k] && styles.chipTextOn]}
                        >
                          {l}
                        </Txt>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
              <View style={styles.gap} />
              <Button
                size="md"
                title={saving ? 'Saving…' : 'Save schedule'}
                onPress={saveSchedule}
                disabled={saving}
              />
              <Txt style={[kit.note, styles.gapTop]}>
                Times are Indian time (IST). You can still turn calls on or off
                by hand at any time.
              </Txt>
            </Card>
          ) : null}
        </>
      ) : null}
      <Sheet
        visible={!!pick}
        onClose={() => setPick(null)}
        title="Choose a time"
      >
        <ScrollView style={styles.timeList}>
          {(pick === 'breakStart' || pick === 'breakEnd'
            ? ['', ...TIMES]
            : TIMES
          ).map(t => (
            <Pressable
              key={t || 'none'}
              onPress={() => {
                setSched(x => ({ ...x, [pick]: t }));
                setPick(null);
              }}
              style={[styles.timeRow, s?.[pick] === t && styles.timeRowOn]}
            >
              <Txt
                style={[styles.timeText, s?.[pick] === t && styles.chipTextOn]}
              >
                {t ? time12(t) : 'No break'}
              </Txt>
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
    </Page>
  );
}

function Toggle({ title, sub, value, onChange, last }) {
  return (
    <Pressable
      onPress={() => onChange(!value)}
      style={[styles.toggle, !last && styles.border]}
    >
      <View style={kit.flex}>
        <Txt style={kit.strong}>{title}</Txt>
        {sub ? <Txt style={kit.muted}>{sub}</Txt> : null}
      </View>
      <Switch
        value={!!value}
        onValueChange={onChange}
        trackColor={{ true: colors.primary }}
        thumbColor={colors.white}
      />
    </Pressable>
  );
}
function TimeBox({ label, value, onPress }) {
  return (
    <Pressable onPress={onPress} style={styles.timeBox}>
      <Txt style={kit.muted}>{label}</Txt>
      <Txt style={kit.strong}>{time12(value)}</Txt>
    </Pressable>
  );
}

// ---- 18. Invite & refer -----------------------------------------------------------------------
// Her code, who used it and what they have paid her, all from the server. The
// terms come from the admin panel too, so what she is promised here is always
// what she is actually paid.
export function DashReferralScreen() {
  const res = useDash('/host/dash/referrals');
  const d = res.data;
  const code = d?.code || '';
  const share = (newHost = false) =>
    Share.share({
      message: newHost
        ? `Become a host on REBU and earn from calls, chats and gifts. Use my referral code ${code} when you apply: https://rebu.live`
        : `Join me on REBU! Download the app and use my code ${code}: https://rebu.live`,
    });
  const terms = d?.terms || {};
  return (
    <Page title="Invite & Refer" res={res}>
      {d ? (
        <>
          <View style={styles.refer}>
            <Txt style={styles.referLabel}>Your referral code</Txt>
            <Txt style={styles.referCode}>{code}</Txt>
            <Txt style={styles.referLabel}>Same as your Host ID</Txt>
          </View>
          <Card>
            <LinkRow
              icon={Share2}
              title="Invite friends"
              subtitle="Share your invitation link"
              onPress={() => share(false)}
            />
            <LinkRow
              icon={UserPlus}
              title="Invite new hosts"
              subtitle="Bring other women to host on REBU"
              onPress={() => share(true)}
              last
            />
          </Card>
          <Card title="Referral rewards">
            {d.enabled ? (
              <Txt style={kit.note}>
                {terms.signupBonus > 0
                  ? `You get ${rupees(
                      terms.signupBonus,
                    )} when someone you invited becomes a host`
                  : 'You earn when someone you invited becomes a host'}
                {terms.earningPct > 0
                  ? `, then ${terms.earningPct}% of what she earns after that.`
                  : '.'}
                {terms.minHostEarnings > 0
                  ? ` Rewards start once she has earned ${rupees(
                      terms.minHostEarnings,
                    )}.`
                  : ''}
              </Txt>
            ) : (
              <Txt style={kit.note}>
                Referral rewards are paused right now. Your code still works, so
                anyone who signs up with it stays yours.
              </Txt>
            )}
            <Line label="Referral earnings" value={rupees(d.earnings)} />
            <Line label="People referred" value={count(d.count)} last />
          </Card>
          <Card title="People you invited">
            {d.people?.length ? (
              d.people.map((p, i) => (
                <Line
                  key={p.id}
                  label={p.name}
                  value={p.isHost ? 'Host' : 'Joined'}
                  last={i === d.people.length - 1}
                />
              ))
            ) : (
              <Empty text="Nobody has used your code yet." />
            )}
          </Card>
        </>
      ) : null}
    </Page>
  );
}

// ---- 19. Rules & guidelines --------------------------------------------------------------------
export function DashRulesScreen({ navigation }) {
  const res = useDash('/host/dash/rules');
  return (
    <Page title="Rules & Guidelines" res={res}>
      <Card>
        {(res.data?.pages || []).map((p, i, a) => (
          <LinkRow
            key={p.slug}
            icon={BookOpen}
            title={p.title}
            onPress={() => navigation.navigate('Content', { page: p.slug })}
            last={i === a.length - 1}
          />
        ))}
        {res.data && !res.data.pages.length ? (
          <Empty text="No rules yet." />
        ) : null}
      </Card>
      <Card>
        <LinkRow
          icon={BookOpen}
          title="Community guidelines"
          onPress={() => navigation.navigate('Content', { page: 'guidelines' })}
        />
        <LinkRow
          icon={BookOpen}
          title="Terms of service"
          onPress={() => navigation.navigate('Content', { page: 'terms' })}
          last
        />
      </Card>
    </Page>
  );
}

// ---- 20. Host ID & account information --------------------------------------------------------
export function DashHostIdScreen() {
  const res = useDash('/host/dash/overview');
  const o = res.data;
  const [qr, setQr] = useState(false);
  return (
    <Page title="Host ID & Account" res={res}>
      {o ? (
        <>
          <Pressable style={styles.idCard} onPress={() => setQr(true)}>
            <View style={kit.flex}>
              <Txt style={styles.referLabel}>Unique Host ID</Txt>
              <Txt style={styles.referCode}>{o.hostId}</Txt>
              <Txt style={styles.referLabel}>Tap to show your QR code</Txt>
            </View>
            <View style={styles.qrSmall}>
              <QRCode value={`https://rebu.live/host/${o.id}`} size={74} />
            </View>
          </Pressable>
          <Card title="Account information">
            <Line label="Registered on REBU" value={dateOnly(o.registeredAt)} />
            <Line label="Host since" value={dateOnly(o.hostSince)} />
            <Line
              label="Registered mobile"
              value={o.phone ? `+91 ${o.phone}` : '—'}
            />
            <Line label="Registered email" value={o.email || 'Not added'} />
            <Line label="Account type" value={o.accountType} />
            <Line
              label="Linked agency ID"
              value={o.agency ? `${o.agency.code} (${o.agency.name})` : 'None'}
            />
            <Line
              label="Host level"
              value={`${o.category?.name || ''} · Level ${o.level}`}
            />
            <Line
              label="Account status"
              value={
                o.status.account.charAt(0).toUpperCase() +
                o.status.account.slice(1)
              }
              last
            />
          </Card>
          <Card title="Verification details">
            <Line
              label="Profile verification"
              value={o.verified ? 'Verified ✓' : 'Not verified'}
            />
            <Line
              label="ID checked"
              value={
                o.idCheck?.type
                  ? `${o.idCheck.type} ••${o.idCheck.last4 || ''}`
                  : '—'
              }
            />
            <Line
              label="Registered through"
              value={
                o.idCheck
                  ? o.idCheck.via === 'app'
                    ? 'App application'
                    : 'WhatsApp registration'
                  : '—'
              }
            />
            <Line
              label="Approved on"
              value={dateOnly(o.idCheck?.approvedAt || o.hostSince)}
              last
            />
          </Card>
          <Button
            title="Share my Host ID"
            variant="outline"
            onPress={() =>
              Share.share({ message: `My REBU Host ID: ${o.hostId}` })
            }
          />
        </>
      ) : null}
      <Sheet
        visible={qr}
        onClose={() => setQr(false)}
        title="Your Host ID QR code"
      >
        {o ? (
          <View style={styles.qrBig}>
            <QRCode value={`https://rebu.live/host/${o.id}`} size={220} />
            <Txt style={styles.referCodeDark}>{o.hostId}</Txt>
            <Txt style={kit.note}>
              Users and your agency can scan this to find your profile.
            </Txt>
          </View>
        ) : null}
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  border: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: {
    paddingHorizontal: 13,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceMuted,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.primary },
  chipText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.text },
  chipTextOn: { color: colors.white },
  label: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
    color: colors.text,
    marginTop: 14,
  },
  times: { flexDirection: 'row', gap: 10, marginTop: 8 },
  timeBox: {
    flex: 1,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
    padding: 10,
    gap: 2,
  },
  clear: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.primary,
    marginTop: 6,
  },
  gap: { height: 14 },
  gapTop: { marginTop: 8 },
  timeList: { maxHeight: 380 },
  timeRow: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
  },
  timeRowOn: { backgroundColor: colors.primary },
  timeText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  refer: {
    backgroundColor: colors.secondary,
    borderRadius: radius.lg,
    padding: 18,
    alignItems: 'center',
  },
  referLabel: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.75)',
  },
  referCode: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    color: colors.white,
    letterSpacing: 3,
    marginVertical: 2,
  },
  referCodeDark: {
    fontFamily: fonts.extrabold,
    fontSize: 26,
    color: colors.text,
    letterSpacing: 3,
    marginTop: 12,
  },
  idCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.secondary,
    borderRadius: radius.lg,
    padding: 16,
    gap: 12,
  },
  qrSmall: { backgroundColor: colors.white, padding: 6, borderRadius: 8 },
  qrBig: { alignItems: 'center', paddingVertical: 10, gap: 6 },
});
