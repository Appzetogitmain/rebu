// Host Dashboard sections 1–5: profile, audio calls, video calls, live, gifts.
import React, { useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  Camera,
  Mic,
  MicOff,
  PhoneIncoming,
  PhoneOff,
  RefreshCw,
  Video as VideoIcon,
  Volume2,
} from 'lucide-react-native';
import { colors, fonts, radius } from '../../theme';
import { useApp } from '../../context/AppContext';
import { canGoLive } from '../../utils/hosting';
import { patch, uploadImage } from '../../api/client';
import Txt from '../../components/Txt';
import Button from '../../components/Button';
import GiftArt from '../../components/GiftArt';
import PhotoSourceSheet from '../../components/PhotoSourceSheet';
import CallAvailability from '../../components/CallAvailability';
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
  duration,
  kit,
  plural,
  rupees,
  useDash,
  usePaged,
} from './kit';

// ---- 1. Host Profile ------------------------------------------------------------
export function DashProfileScreen({ navigation }) {
  const res = useDash('/host/dash/overview');
  const o = res.data;
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const setCover = async uri => {
    setSaving(true);
    try {
      const url = await uploadImage(uri);
      await patch('/host/dash/profile', { cover: url });
      res.reload();
    } catch (e) {
      Alert.alert('Cover photo', e.message);
    } finally {
      setSaving(false);
    }
  };
  const verified = o?.verified
    ? 'Verified ✓'
    : o?.verification === 'pending'
    ? 'Under review'
    : 'Not verified';
  return (
    <Page title="My Profile" res={res}>
      {o ? (
        <>
          <Card style={styles.noPad}>
            <Pressable onPress={() => setPicker(true)}>
              {o.cover ? (
                <Image source={{ uri: o.cover }} style={styles.cover} />
              ) : (
                <View style={[styles.cover, styles.coverEmpty]} />
              )}
              <View style={styles.coverBtn}>
                <Camera size={14} color={colors.white} />
                <Txt style={styles.coverBtnText}>
                  {saving
                    ? 'Saving…'
                    : o.cover
                    ? 'Change cover'
                    : 'Add cover photo'}
                </Txt>
              </View>
            </Pressable>
            <View style={styles.profileHead}>
              <Image
                source={o.photo ? { uri: o.photo } : undefined}
                style={styles.avatar}
              />
              <View style={kit.flex}>
                <Txt style={styles.name}>{o.name}</Txt>
                <Txt style={kit.muted}>Host ID {o.hostId}</Txt>
              </View>
            </View>
            {o.photos?.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.photos}
              >
                {o.photos.map(p => (
                  <Image key={p} source={{ uri: p }} style={styles.photo} />
                ))}
              </ScrollView>
            ) : null}
          </Card>
          <Stats
            cols={3}
            items={[
              {
                label: 'Rating',
                value: o.ratingCount ? `★ ${o.rating}` : 'New',
                sub: o.ratingCount
                  ? plural(o.ratingCount, 'rating')
                  : 'no ratings yet',
              },
              { label: 'Followers', value: count(o.followers) },
              {
                label: 'Total calls',
                value: count(o.totalCalls),
                sub: `${o.audioCalls} audio · ${o.videoCalls} video`,
              },
            ]}
          />
          <Card title="About me">
            <Line label="Host ID" value={o.hostId} />
            <Line label="Name" value={o.name} />
            <Line
              label="Age & gender"
              value={[o.age ? `${o.age} yrs` : null, o.gender]
                .filter(Boolean)
                .join(' · ')}
            />
            <Line
              label="Country & city"
              value={[o.country, o.city].filter(Boolean).join(' · ')}
            />
            <Line label="Languages" value={(o.languages || []).join(', ')} />
            <Line label="About / bio" value={o.bio} />
            <Line label="Profile verification" value={verified} last />
          </Card>
          <Button
            title="Edit profile"
            onPress={() => navigation.navigate('EditProfile')}
          />
          {!o.verified ? (
            <Button
              title="Verify my profile"
              variant="outline"
              onPress={() => navigation.navigate('Verification')}
            />
          ) : null}
        </>
      ) : null}
      <PhotoSourceSheet
        visible={picker}
        onClose={() => setPicker(false)}
        onPicked={uri => {
          setPicker(false);
          setCover(uri);
        }}
      />
    </Page>
  );
}

// ---- 2 / 3. Audio and video call sessions -----------------------------------------
function CallsPage({ type, navigation }) {
  const { setHostAvailable, hostAvail } = useApp();
  const [range, setRange] = useState('month');
  const label = type === 'video' ? 'Video' : 'Audio';
  const res = useDash(`/host/dash/calls?type=${type}&range=${range}&limit=1`);
  const list = usePaged(`/host/dash/calls?type=${type}&range=${range}`);
  const s = res.data?.stats;
  const on = hostAvail[type];
  return (
    <Page title={`${label} Calls`} res={res}>
      <Card>
        <View style={kit.row}>
          <View style={kit.flex}>
            <Txt style={kit.strong}>
              Available for {label.toLowerCase()} calls
            </Txt>
            <Txt style={kit.muted}>
              {on
                ? 'Users can call you now'
                : 'Off: users can’t start this call type'}
            </Txt>
          </View>
          <Button
            size="sm"
            title={on ? 'Turn off' : 'Turn on'}
            variant={on ? 'outline' : 'primary'}
            onPress={() => setHostAvailable(type, !on)}
          />
        </View>
        <View style={styles.sep} />
        <LinkRow
          icon={type === 'video' ? VideoIcon : PhoneIncoming}
          title={`Per minute rate: ${res.data?.rate ?? '—'} coins`}
          subtitle="Change your prices in Host Center"
          onPress={() => navigation.navigate('HostCenter')}
          last
        />
      </Card>
      <Tabs value={range} onChange={setRange} />
      {s ? (
        <Stats
          items={[
            {
              label: `${label} call earnings`,
              value: rupees(s.earnings),
              tone: 'good',
            },
            { label: 'Answered calls', value: count(s.calls) },
            {
              label: 'Missed / declined',
              value: count(s.missed),
              tone: s.missed ? 'bad' : undefined,
            },
            { label: 'Paid minutes', value: count(s.minutes) },
            {
              label: 'Talk time',
              value: duration(s.talkSeconds),
              sub: `avg ${duration(s.avgSeconds)} per call`,
            },
            {
              label: 'Rating from callers',
              value: s.rating ? `★ ${s.rating}` : '—',
            },
          ]}
        />
      ) : null}
      <Card title="During a call">
        {[
          [
            PhoneIncoming,
            'Incoming call',
            'Full-screen alert with the caller’s name; Accept or Reject.',
          ],
          [
            type === 'video' ? Camera : Mic,
            type === 'video'
              ? 'Camera on / off · front / back'
              : 'Mute / unmute',
            type === 'video'
              ? 'Turn your camera off any time or flip it.'
              : 'Tap the mic to mute yourself.',
          ],
          [
            type === 'video' ? MicOff : Volume2,
            type === 'video' ? 'Microphone on / off' : 'Speaker on / off',
            type === 'video'
              ? 'Mute your microphone.'
              : 'Switch between speaker and earpiece.',
          ],
          [
            type === 'video' ? Volume2 : RefreshCw,
            type === 'video' ? 'Speaker on / off' : 'Call timer',
            type === 'video'
              ? 'Switch between speaker and earpiece.'
              : 'The duration and your earnings show live.',
          ],
          [
            PhoneOff,
            'End call',
            'You’re paid for every started minute while connected.',
          ],
        ].map(([Icon, title, sub], i, a) => (
          <LinkRow
            key={title}
            icon={Icon}
            title={title}
            subtitle={sub}
            last={i === a.length - 1}
            right={<View />}
            onPress={() => {}}
          />
        ))}
      </Card>
      <Card title={`${label} call history`}>
        {list.items.length ? (
          list.items.map((c, i) => (
            <View
              key={c.id}
              style={[
                styles.item,
                i < list.items.length - 1 && styles.itemBorder,
              ]}
            >
              <Image
                source={c.caller.photo ? { uri: c.caller.photo } : undefined}
                style={styles.small}
              />
              <View style={kit.flex}>
                <Txt style={kit.strong}>{c.caller.name}</Txt>
                <Txt style={kit.muted}>
                  {c.status === 'answered'
                    ? `${duration(c.duration)} · ${c.minutes} min paid`
                    : c.status === 'declined'
                    ? 'Declined'
                    : c.status === 'missed'
                    ? 'Missed'
                    : c.status}{' '}
                  · {dateTime(c.at)}
                </Txt>
              </View>
              <Txt style={c.earnings ? kit.plus : kit.muted}>
                {c.earnings ? `+${rupees(c.earnings)}` : '—'}
              </Txt>
            </View>
          ))
        ) : (
          <Empty
            text={
              list.loading
                ? 'Loading…'
                : `No ${label.toLowerCase()} calls in this period.`
            }
          />
        )}
        <MoreButton list={list} />
      </Card>
    </Page>
  );
}
export const DashAudioScreen = props => <CallsPage {...props} type="voice" />;
export const DashVideoScreen = props => <CallsPage {...props} type="video" />;

// ---- 4. Live streaming ----------------------------------------------------------------
export function DashLiveScreen({ navigation }) {
  const { user, config } = useApp();
  const [range, setRange] = useState('month');
  const res = useDash(`/host/dash/lives?range=${range}&limit=1`);
  const list = usePaged(`/host/dash/lives?range=${range}`);
  const s = res.data?.stats;
  return (
    <Page title="Live Streaming" res={res}>
      {canGoLive(user, config) ? (
        <Button
          title="Start live streaming"
          onPress={() => navigation.navigate('GoLive')}
        />
      ) : null}
      <Tabs value={range} onChange={setRange} />
      {s ? (
        <Stats
          items={[
            {
              label: 'Live income',
              value: rupees(s.income),
              tone: 'good',
              sub: plural(s.gifts, 'gift'),
            },
            { label: 'Live sessions', value: count(s.sessions) },
            {
              label: 'Time live',
              value: `${s.hours} h`,
              sub: `${count(s.minutes)} min`,
            },
            {
              label: 'Audience',
              value: count(s.viewers),
              sub: `best peak ${count(s.peak)} at once`,
            },
          ]}
        />
      ) : null}
      <Card title="Live history">
        {list.items.length ? (
          list.items.map((l, i) => (
            <View
              key={l.id}
              style={[
                styles.liveItem,
                i < list.items.length - 1 && styles.itemBorder,
              ]}
            >
              <View style={kit.row}>
                <Txt style={[kit.strong, kit.flex]} numberOfLines={1}>
                  {l.live ? '🔴 ' : ''}
                  {l.title}
                </Txt>
                <Txt style={kit.plus}>+{rupees(l.income)}</Txt>
              </View>
              <Txt style={kit.muted}>
                {dateTime(l.startedAt)} · {l.minutes} min ·{' '}
                {l.mode === 'premium' ? 'Premium' : 'Free'}
              </Txt>
              <Txt style={kit.muted}>
                👀 {plural(l.viewers, 'viewer')} (peak {l.peak}) · 💬{' '}
                {plural(l.comments, 'comment')} · 🎁 {plural(l.gifts, 'gift')}
              </Txt>
              {l.topGifters.length ? (
                <Txt style={kit.muted}>
                  Top gifters:{' '}
                  {l.topGifters
                    .map(g => `${g.name} (${count(g.coins)})`)
                    .join(', ')}
                </Txt>
              ) : null}
            </View>
          ))
        ) : (
          <Empty
            text={list.loading ? 'Loading…' : 'No lives in this period.'}
          />
        )}
        <MoreButton list={list} />
      </Card>
      <Txt style={kit.note}>
        Live comments, the viewer list and gifts show on screen while you’re
        live. Income here counts gifts and tickets received during lives.
      </Txt>
    </Page>
  );
}

// ---- 5. Gifts -------------------------------------------------------------------------
export function DashGiftsScreen() {
  const { config } = useApp();
  const [range, setRange] = useState('month');
  const [tab, setTab] = useState('history');
  const res = useDash(`/host/dash/gifts?range=${range}&limit=1`);
  const list = usePaged(`/host/dash/gifts?range=${range}`);
  const d = res.data;
  const catalog = (config?.gifts || [])
    .filter(g => g.active !== false)
    .sort((a, b) => a.coins - b.coins);
  return (
    <Page title="Gifts" res={res}>
      <Tabs value={range} onChange={setRange} />
      {d ? (
        <Stats
          cols={3}
          items={[
            { label: 'Gifts received', value: count(d.stats.count) },
            {
              label: 'Gift value',
              value: `${count(d.stats.coins)}`,
              sub: 'coins',
            },
            {
              label: 'Gift earnings',
              value: rupees(d.stats.earnings),
              tone: 'good',
            },
          ]}
        />
      ) : null}
      <Tabs
        options={[
          { key: 'history', label: 'History' },
          { key: 'collection', label: 'Collection' },
          { key: 'ranking', label: 'Top gifters' },
          { key: 'list', label: 'Gift list' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'history' ? (
        <Card title="Gift history">
          {list.items.length ? (
            list.items.map((g, i) => (
              <View
                key={g.id}
                style={[
                  styles.item,
                  i < list.items.length - 1 && styles.itemBorder,
                ]}
              >
                <View style={kit.flex}>
                  <Txt style={kit.strong}>{g.gift}</Txt>
                  <Txt style={kit.muted}>
                    From {g.from} · {g.where} · {dateTime(g.at)}
                  </Txt>
                </View>
                <View style={styles.right}>
                  <Txt style={kit.plus}>+{rupees(g.earnings)}</Txt>
                  <Txt style={kit.muted}>{count(g.coins)} coins</Txt>
                </View>
              </View>
            ))
          ) : (
            <Empty
              text={list.loading ? 'Loading…' : 'No gifts in this period.'}
            />
          )}
          <MoreButton list={list} />
        </Card>
      ) : tab === 'collection' ? (
        <Card title="Gift collection">
          {d?.collection.length ? (
            d.collection.map((g, i) => (
              <Line
                key={g.gift}
                label={g.gift}
                value={`${g.count} × · ${count(g.coins)} coins`}
                last={i === d.collection.length - 1}
              />
            ))
          ) : (
            <Empty text="No gifts yet." />
          )}
        </Card>
      ) : tab === 'ranking' ? (
        <Card title="Gift ranking: who sent you the most">
          {d?.ranking.length ? (
            d.ranking.map((g, i) => (
              <Line
                key={g.id}
                label={`#${g.rank}  ${g.name}`}
                value={`${count(g.coins)} coins · ${plural(g.count, 'gift')}`}
                last={i === d.ranking.length - 1}
              />
            ))
          ) : (
            <Empty text="No gifts yet." />
          )}
        </Card>
      ) : (
        <Card title="Gift list and values">
          {catalog.map((g, i) => (
            <View
              key={g.key}
              style={[styles.item, i < catalog.length - 1 && styles.itemBorder]}
            >
              <GiftArt gift={g} size={38} />
              <Txt style={[kit.strong, kit.flex]}>{g.name}</Txt>
              <Txt style={kit.muted}>{count(g.coins)} coins</Txt>
            </View>
          ))}
        </Card>
      )}
      <Txt style={kit.note}>
        Gift value is what the sender paid in coins; gift earnings are your
        share after commission. Gift animations play for you and everyone
        watching when a gift arrives.
      </Txt>
    </Page>
  );
}

export const dateFmt = dateOnly;

const styles = StyleSheet.create({
  noPad: { padding: 0, overflow: 'hidden' },
  cover: { height: 120, width: '100%' },
  coverEmpty: { backgroundColor: '#FCE8EF' },
  coverBtn: {
    position: 'absolute',
    right: 10,
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 14,
  },
  coverBtnText: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.white,
  },
  profileHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    paddingHorizontal: 14,
    marginTop: -32,
    paddingBottom: 12,
  },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 3,
    borderColor: colors.surface,
    backgroundColor: colors.surfaceMuted,
  },
  name: { fontFamily: fonts.extrabold, fontSize: 19, color: colors.text },
  photos: { gap: 8, paddingHorizontal: 14, paddingBottom: 14 },
  photo: { width: 70, height: 88, borderRadius: radius.sm },
  sep: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderStrong,
    marginVertical: 8,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  itemBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  liveItem: { paddingVertical: 10, gap: 2 },
  small: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceMuted,
  },
  right: { alignItems: 'flex-end' },
});

export { CallAvailability };
