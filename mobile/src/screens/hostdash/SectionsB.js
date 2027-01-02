// Host Dashboard sections 6–10: wallet, transactions, withdrawals, agency, ranking & rewards.
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  BadgeCheck,
  ChevronRight,
  Landmark,
  Lock,
  ShieldAlert,
  Mail,
  MessageCircle,
  Phone,
  Trophy,
} from 'lucide-react-native';
import { colors, fonts, radius } from '../../theme';
import { post } from '../../api/client';
import { useSocketEvent } from '../../api/socket';
import Txt from '../../components/Txt';
import Button from '../../components/Button';
import Sheet from '../../components/Sheet';
import WithdrawalStatus from '../../components/WithdrawalStatus';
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
  rupees,
  useDash,
  usePaged,
} from './kit';

const INCOME_LABELS = [
  ['audio', 'Audio call income'],
  ['video', 'Video call income'],
  ['live', 'Live streaming income'],
  ['gift', 'Gift income (calls & chat)'],
  ['message', 'Message income'],
  ['bonus', 'Bonus income'],
];

/** The purple balance bar. Tappable (onPress) it opens the full wallet. */
function BalanceBar({ balance, onPress }) {
  const inner = (
    <>
      <View style={kit.row}>
        <Txt style={[styles.balanceLabel, kit.flex]}>Available balance</Txt>
        {onPress ? <ChevronRight size={18} color={colors.white} /> : null}
      </View>
      <Txt style={styles.balanceValue}>{rupees(balance.available)}</Txt>
      <View style={styles.balanceRow}>
        <View style={kit.flex}>
          <Txt style={styles.balanceLabel}>Total balance</Txt>
          <Txt style={styles.balanceSmall}>{rupees(balance.total)}</Txt>
        </View>
        <View style={kit.flex}>
          <Txt style={styles.balanceLabel}>Pending</Txt>
          <Txt style={styles.balanceSmall}>{rupees(balance.pending)}</Txt>
        </View>
        <View style={kit.flex}>
          <Txt style={styles.balanceLabel}>Withdrawn</Txt>
          <Txt style={styles.balanceSmall}>{rupees(balance.withdrawn)}</Txt>
        </View>
      </View>
    </>
  );
  if (!onPress) return <View style={styles.balance}>{inner}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.balance, pressed && styles.pressed]}
    >
      {inner}
    </Pressable>
  );
}

// ---- 6. My Wallet ---------------------------------------------------------------------
export function DashWalletScreen() {
  const res = useDash('/host/dash/wallet');
  const [period, setPeriod] = useState('today');
  const w = res.data;
  const p = w?.[period];
  return (
    <Page title="My Wallet" res={res}>
      {w ? (
        <>
          <BalanceBar balance={w.balance} />
          <Txt style={kit.note}>
            Pending = earnings under review ({rupees(w.balance.onHold)}) +
            withdrawals being paid ({rupees(w.balance.pendingPayout)}).
          </Txt>
          <Stats
            cols={3}
            items={[
              { label: 'Today', value: rupees(w.today.net) },
              {
                label: 'This week',
                value: rupees(w.week.net),
                sub: 'last 7 days',
              },
              {
                label: 'This month',
                value: rupees(w.month.net),
                sub: 'last 30 days',
              },
            ]}
          />
          <Tabs
            options={[
              { key: 'today', label: 'Today' },
              { key: 'yesterday', label: 'Yesterday' },
              { key: 'week', label: '7 Days' },
            ]}
            value={period}
            onChange={setPeriod}
          />
          <Card title="Income by type">
            {INCOME_LABELS.map(([k, label], i) => (
              <Line
                key={k}
                label={label}
                value={rupees(p?.by?.[k])}
                last={i === INCOME_LABELS.length - 1}
              />
            ))}
            <View style={styles.total}>
              <Txt style={kit.strong}>Total earned</Txt>
              <Txt style={kit.plus}>{rupees(p?.net)}</Txt>
            </View>
          </Card>
        </>
      ) : null}
    </Page>
  );
}

const pct = n => `${Number.isInteger(Number(n)) ? n : Number(n).toFixed(1)}%`;

/** One transaction, worked out step by step. */
function BreakdownSheet({ tx, onClose }) {
  const b = tx?.breakdown;
  let lines = [];
  if (tx && b && tx.type === 'withdrawal') {
    const hasSplit = b.tds > 0 || b.transferFee > 0 || !b.fee;
    lines = [
      ['You asked for', rupees(b.amount)],
      hasSplit
        ? [
            `TDS (${pct(
              b.tdsPct ??
                (b.amount
                  ? Math.round(((b.tds || 0) / b.amount) * 1000) / 10
                  : 0),
            )})`,
            rupees(-(b.tds || 0)),
          ]
        : null,
      hasSplit
        ? [
            `Transfer fee (${pct(
              b.transferFeePct ??
                (b.amount
                  ? Math.round(((b.transferFee || 0) / b.amount) * 1000) / 10
                  : 0),
            )})`,
            rupees(-(b.transferFee || 0)),
          ]
        : null,
      !hasSplit && b.fee > 0
        ? [
            `Fee (${pct(Math.round((b.fee / b.amount) * 1000) / 10)})`,
            rupees(-b.fee),
          ]
        : null,
      ['Sent to your account', rupees(b.net), true],
      b.method ? ['To', b.method] : null,
      b.utr ? ['Bank reference (UTR)', b.utr] : null,
    ];
  } else if (tx && b && b.coins > 0 && b.commission > 0) {
    lines = [
      b.minutes ? ['Call length', `${count(b.minutes)} min`] : null,
      [
        `User paid ${count(b.coins)} coins`,
        `${count(b.coins)} × ${rupees(b.gross / b.coins)} = ${rupees(b.gross)}`,
      ],
      [
        `REBU commission${
          b.commissionPct != null ? ` (${pct(b.commissionPct)})` : ''
        }`,
        rupees(-b.commission),
      ],
      b.agency > 0 ? ['Your agency’s share', rupees(-b.agency)] : null,
      ['You earned', rupees(b.net), true],
    ];
  } else if (tx && b) {
    lines = [
      [
        tx.type === 'bonus'
          ? 'Bonus from REBU (no commission)'
          : b.net < 0
            ? 'Deducted by REBU'
            : 'Added by REBU',
        rupees(b.net),
        true,
      ],
    ];
  }
  lines = lines.filter(Boolean);
  return (
    <Sheet visible={!!tx} onClose={onClose} title={tx?.title || ''}>
      {tx ? (
        <View>
          <Txt style={kit.muted}>
            {[
              tx.userCode ? `User ${tx.userCode}` : null,
              tx.detail,
              dateTime(tx.at),
              `ID ${tx.txnId}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Txt>
          <View style={styles.breakdown}>
            {lines.map(([label, value, strong], i) => (
              <Line
                key={label}
                label={label}
                value={value}
                strong={strong}
                last={i === lines.length - 1}
              />
            ))}
          </View>
          {tx.type !== 'withdrawal' && b?.coins > 0 ? (
            <Txt style={kit.note}>
              Worked out when you earned it, so later price changes don’t change
              it. Something looks wrong? Help & Support → Payment issue.
            </Txt>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

// ---- 7. Transaction history ---------------------------------------------------------------
const TX_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'voice', label: 'Audio Call' },
  { key: 'video', label: 'Video Call' },
  { key: 'live_gift', label: 'Live Streaming Gifts' },
  { key: 'gift', label: 'Gifts' },
  { key: 'chat', label: 'Message' },
];
// What the summary above the list counts, per tab.
const TX_SUMMARY = {
  all: ['Earnings', null],
  voice: ['Audio calls', 'minutes'],
  video: ['Video calls', 'minutes'],
  live_gift: ['Live gifts', null],
  gift: ['Gifts', null],
  chat: ['Messages', null],
};
const STATUS_TONE = {
  completed: colors.success,
  paid: colors.success,
  pending: colors.warning,
  processing: colors.warning,
  'on hold': colors.warning,
  rejected: colors.danger,
  reversed: colors.danger,
};

/** "12 audio calls · 86 min · ₹1,240 earned" above the list. */
function TxTotals({ filter, res }) {
  const totals = res?.filter === filter ? res.totals : null;
  if (!totals?.count) return null;
  const [what, unit] = TX_SUMMARY[filter] || TX_SUMMARY.all;
  return (
    <Card>
      <View style={kit.row}>
        <Txt style={[kit.muted, kit.flex]}>
          {count(totals.count)} {what.toLowerCase()}
          {unit && totals.minutes ? ` · ${count(totals.minutes)} min` : ''}
        </Txt>
        <Txt style={kit.plus}>{rupees(totals.net)}</Txt>
      </View>
      <Txt style={kit.note}>Everything you earned here, all time.</Txt>
    </Card>
  );
}

export function DashTransactionsScreen() {
  const [filter, setFilter] = useState('all');
  const [sel, setSel] = useState(null);
  const list = usePaged(`/host/dash/transactions?filter=${filter}`);
  return (
    <Page
      title="Transaction History"
      res={{
        data: true,
        reload: list.reload,
        loading: list.loading && !list.items.length,
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {TX_FILTERS.map(f => (
          <Pressable
            key={f.key}
            onPress={() => setFilter(f.key)}
            style={[styles.chip, filter === f.key && styles.chipOn]}
          >
            <Txt
              style={[styles.chipText, filter === f.key && styles.chipTextOn]}
            >
              {f.label}
            </Txt>
          </Pressable>
        ))}
      </ScrollView>
      <TxTotals filter={filter} res={list.extra} />
      <Card>
        {list.items.length ? (
          list.items.map((t, i) => (
            <Pressable
              key={t.id}
              disabled={!t.breakdown}
              onPress={() => setSel(t)}
              style={({ pressed }) => [
                styles.tx,
                i < list.items.length - 1 && styles.border,
                pressed && styles.pressed,
              ]}
            >
              <View style={kit.row}>
                <Txt style={[kit.strong, kit.flex]}>{t.title}</Txt>
                <Txt style={t.amount < 0 ? kit.minus : kit.plus}>
                  {t.amount < 0 ? rupees(t.amount) : `+${rupees(t.amount)}`}
                </Txt>
              </View>
              {t.userCode || t.detail ? (
                <View style={kit.row}>
                  {t.userCode ? (
                    <Txt style={styles.userCode}>{t.userCode}</Txt>
                  ) : null}
                  {t.detail ? (
                    <Txt style={[kit.muted, kit.flex]}>{t.detail}</Txt>
                  ) : null}
                </View>
              ) : null}
              <View style={kit.row}>
                <Txt style={[kit.muted, kit.flex]}>
                  {dateTime(t.at)} · ID {t.txnId}
                </Txt>
                <Txt
                  style={[
                    styles.status,
                    { color: STATUS_TONE[t.status] || colors.textMuted },
                  ]}
                >
                  {t.status}
                </Txt>
              </View>
            </Pressable>
          ))
        ) : (
          <Empty
            text={
              list.loading
                ? 'Loading…'
                : list.error || 'No transactions here yet.'
            }
          />
        )}
        <MoreButton list={list} />
      </Card>
      {list.items.some(t => t.breakdown) ? (
        <Txt style={kit.note}>Tap a line to see how it was worked out.</Txt>
      ) : null}
      <BreakdownSheet tx={sel} onClose={() => setSel(null)} />
    </Page>
  );
}

// ---- 8. Withdrawals ------------------------------------------------------------------------
const WD_TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  // Money REBU added or took off by hand. It isn't earned from a user, so the
  // transaction history leaves it out and it is shown here instead.
  { key: 'adjustments', label: 'Bonus & adjustments' },
];
const WD_LABEL = {
  requested: 'Pending',
  processing: 'Approved',
  paid: 'Paid',
  rejected: 'Rejected',
};
const WD_TONE = {
  requested: colors.warning,
  processing: colors.warning,
  paid: colors.success,
  rejected: colors.danger,
};

export function DashWithdrawalsScreen({ navigation }) {
  const wallet = useDash('/host/dash/wallet');
  const methods = useDash('/host/payout-methods');
  const [tab, setTab] = useState('all');
  const adjusting = tab === 'adjustments';
  const list = usePaged(
    adjusting ? '/host/withdrawals?kind=adjustments' : '/host/withdrawals',
  );
  const reload = () => {
    wallet.reload();
    methods.reload();
    list.reload();
  };
  useSocketEvent('withdrawal:update', reload);
  // Coming back from the Withdraw screen (the first focus is the initial load).
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    let first = true;
    return navigation.addListener('focus', () => {
      if (!first) latest.current();
      first = false;
    });
  }, [navigation]);
  const w = wallet.data;
  const items = adjusting
    ? list.items
    : list.items.filter(x =>
        tab === 'all'
          ? true
          : tab === 'pending'
            ? x.status === 'requested'
            : tab === 'approved'
              ? ['processing', 'paid'].includes(x.status)
              : x.status === 'rejected',
      );
  const accounts = methods.data?.items || [];
  const kycStatus = methods.data?.kyc?.status || 'none';
  const kycReason = methods.data?.kyc?.reason || '';
  return (
    <Page title="Withdrawals" res={wallet}>
      {w ? (
        <>
          <BalanceBar
            balance={w.balance}
            onPress={() => navigation.navigate('DashWallet')}
          />
          <Txt style={kit.note}>
            Tap the balance to see your full wallet. Minimum withdrawal{' '}
            {rupees(w.minWithdraw)}.
          </Txt>
          <Button
            title={
              kycStatus === 'verified'
                ? 'Withdraw money'
                : 'Complete KYC to withdraw'
            }
            disabled={
              kycStatus === 'verified' && w.balance.available < w.minWithdraw
            }
            onPress={() =>
              navigation.navigate(
                kycStatus === 'verified' ? 'Withdraw' : 'HostKyc',
              )
            }
          />
          {w.balance.available < w.minWithdraw ? (
            <Txt style={kit.note}>
              You can withdraw once your available balance reaches{' '}
              {rupees(w.minWithdraw)}.
            </Txt>
          ) : null}
          <Card
            title="KYC & bank account"
            right={
              kycStatus === 'verified' ? (
                <View style={styles.verified}>
                  <BadgeCheck size={14} color={colors.success} />
                  <Txt style={styles.verifiedTxt}>Verified</Txt>
                </View>
              ) : kycStatus === 'pending' ? (
                <Txt style={styles.waiting}>Being checked</Txt>
              ) : null
            }
          >
            {kycStatus === 'verified' ? (
              <>
                {accounts.map((m, i) => (
                  <Line
                    key={m.id}
                    label={m.kind === 'upi' ? 'UPI ID' : 'Bank account'}
                    value={m.label || m.upi || m.account}
                    last={i === accounts.length - 1}
                  />
                ))}
                <LinkRow
                  icon={Lock}
                  title="Only REBU can change this"
                  subtitle="Tap to see your verified details"
                  onPress={() => navigation.navigate('HostKyc')}
                  last
                />
              </>
            ) : (
              <LinkRow
                icon={kycStatus === 'rejected' ? ShieldAlert : Landmark}
                title={
                  kycStatus === 'pending'
                    ? 'Your documents are being checked'
                    : kycStatus === 'rejected'
                      ? 'Send your details again'
                      : 'Complete KYC verification'
                }
                subtitle={
                  kycStatus === 'pending'
                    ? 'Usually done within a few hours'
                    : kycStatus === 'rejected'
                      ? kycReason || 'Tap to see what to fix'
                      : 'Aadhaar and bank details — needed before your first withdrawal'
                }
                onPress={() => navigation.navigate('HostKyc')}
                last
              />
            )}
          </Card>
        </>
      ) : null}
      <Tabs options={WD_TABS} value={tab} onChange={setTab} />
      <Card title={adjusting ? 'Bonus & adjustments' : 'Withdrawal history'}>
        {adjusting ? (
          <Txt style={kit.note}>
            Money REBU added to or took off your balance by hand. It isn’t
            earned from a user, so it isn’t in your transaction history.
          </Txt>
        ) : null}
        {items.length ? (
          items.map((x, i) =>
            x.kind === 'adjustment' ? (
              <View
                key={x.id}
                style={[styles.tx, i < items.length - 1 && styles.border]}
              >
                <View style={kit.row}>
                  <Txt style={[kit.strong, kit.flex]}>{x.title}</Txt>
                  <Txt style={x.amount < 0 ? kit.minus : kit.plus}>
                    {x.amount < 0 ? rupees(x.amount) : `+${rupees(x.amount)}`}
                  </Txt>
                </View>
                {x.detail ? <Txt style={kit.muted}>{x.detail}</Txt> : null}
                <Txt style={kit.muted}>{dateTime(x.createdAt)}</Txt>
              </View>
            ) : (
              <View
                key={x.id}
                style={[styles.tx, i < items.length - 1 && styles.border]}
              >
                <View style={kit.row}>
                  <Txt style={[kit.strong, kit.flex]}>{rupees(x.amount)}</Txt>
                  <Txt style={[styles.status, { color: WD_TONE[x.status] }]}>
                    {WD_LABEL[x.status] || x.status}
                  </Txt>
                </View>
                <Txt style={kit.muted}>
                  {x.method?.label ||
                    (x.method?.kind === 'upi' ? 'UPI' : 'Bank')}{' '}
                  ·{' '}
                  {x.tds > 0 || x.transferFee > 0 || !x.fee
                    ? `TDS ${rupees(x.tds || 0)} · Transfer fee ${rupees(
                        x.transferFee || 0,
                      )}`
                    : `fee ${rupees(x.fee)}`}{' '}
                  · you get {rupees(x.net)}
                </Txt>
                <Txt style={kit.muted}>
                  Requested {dateTime(x.createdAt)}
                  {x.paidAt ? ` · paid ${dateOnly(x.paidAt)}` : ''}
                  {x.utr ? ` · UTR ${x.utr}` : ''}
                </Txt>
                <WithdrawalStatus withdrawal={x} onChanged={reload} />
              </View>
            ),
          )
        ) : (
          <Empty
            text={
              list.loading
                ? 'Loading…'
                : adjusting
                  ? 'REBU hasn’t added or taken off anything by hand.'
                  : 'No withdrawals here yet.'
            }
          />
        )}
        <MoreButton list={list} />
      </Card>
    </Page>
  );
}

// ---- 9. Agency ----------------------------------------------------------------------------------
export function DashAgencyScreen({ navigation }) {
  const res = useDash('/host/dash/agency');
  const a = res.data?.agency;
  const p = res.data?.performance;
  const phone = a?.manager.phone?.replace(/[^\d+]/g, '');
  return (
    <Page title="Agency" res={res}>
      {res.data && !a ? (
        <Card>
          <Txt style={kit.strong}>You’re an independent host</Txt>
          <Txt style={kit.note}>
            You don’t belong to an agency. If an agency referred you, join it
            with its code in Host Center.
          </Txt>
          <View style={styles.gap} />
          <Button
            size="md"
            title="Join an agency"
            variant="outline"
            onPress={() => navigation.navigate('HostCenter')}
          />
        </Card>
      ) : a ? (
        <>
          <Card title="Agency details">
            <Line label="Agency name" value={a.name} />
            <Line label="Agency ID" value={a.code} />
            <Line label="City" value={a.city} />
            <Line
              label="Status"
              value={
                a.status === 'active' ? 'Joined · active' : 'Agency suspended'
              }
            />
            <Line label="Joined on" value={dateOnly(a.joinedAt)} />
            <Line label="Hosts in agency" value={count(a.hosts)} />
            <Line
              label="Agency commission"
              value={`${a.cut}% of your share`}
              last
            />
          </Card>
          <Card title="Agency manager">
            <Line label="Name" value={a.manager.name} />
            <Line label="Phone" value={a.manager.phone} />
            <Line label="Email" value={a.manager.email} last />
            <View style={styles.contact}>
              {phone ? (
                <ContactBtn
                  icon={Phone}
                  label="Call"
                  onPress={() => Linking.openURL(`tel:${phone}`)}
                />
              ) : null}
              {phone ? (
                <ContactBtn
                  icon={MessageCircle}
                  label="WhatsApp"
                  onPress={() =>
                    Linking.openURL(`https://wa.me/${phone.replace('+', '')}`)
                  }
                />
              ) : null}
              {a.manager.email ? (
                <ContactBtn
                  icon={Mail}
                  label="Email"
                  onPress={() => Linking.openURL(`mailto:${a.manager.email}`)}
                />
              ) : null}
            </View>
          </Card>
          {p ? (
            <Card title={`Agency performance · ${p.period}`}>
              <Line
                label="Users paid for you"
                value={rupees(p.earnedFromUsers)}
              />
              <Line label="Your earnings" value={rupees(p.myEarnings)} />
              <Line
                label="Agency earned from you"
                value={rupees(p.agencyFromMe)}
              />
              <Line
                label="Your rank in the agency"
                value={
                  p.rankInAgency
                    ? `#${p.rankInAgency} of ${p.hostsEarning}`
                    : '—'
                }
                last
              />
            </Card>
          ) : null}
          <Card title="Agency rules">
            <Txt style={kit.note}>
              {a.rules ||
                'Your agency hasn’t added rules yet. REBU’s host rules always apply.'}
            </Txt>
          </Card>
        </>
      ) : null}
    </Page>
  );
}

function ContactBtn({ icon: Icon, label, onPress }) {
  return (
    <Pressable onPress={onPress} style={styles.contactBtn}>
      <Icon size={16} color={colors.primary} />
      <Txt style={styles.contactText}>{label}</Txt>
    </Pressable>
  );
}

// ---- 10. Ranking & rewards --------------------------------------------------------------------
export function DashRankingScreen({ navigation }) {
  const res = useDash('/host/dash/rewards');
  const targets = useDash('/host/targets');
  const d = res.data;
  const claim = async t => {
    try {
      await post(`/host/targets/${t.id}/claim`);
      Alert.alert(
        'Reward claimed',
        `${t.reward} coins worth of bonus was added to your earnings.`,
      );
      targets.reload();
    } catch (e) {
      Alert.alert('Couldn’t claim', e.message);
    }
  };
  const rank = r => (r?.rank ? `#${r.rank}` : '—');
  return (
    <Page title="Ranking & Rewards" res={res}>
      {d ? (
        <>
          <Stats
            cols={3}
            items={[
              {
                label: 'Today',
                value: rank(d.ranking.day),
                sub: `${count(d.ranking.day.points)} pts`,
              },
              {
                label: 'This week',
                value: rank(d.ranking.week),
                sub: `${count(d.ranking.week.points)} pts`,
              },
              {
                label: 'This month',
                value: rank(d.ranking.month),
                sub: `${count(d.ranking.month.points)} pts`,
              },
            ]}
          />
          <Txt style={kit.note}>
            Points = coins users spend on you (calls, messages, gifts, tickets).
            Rankings update instantly.
          </Txt>
          <Card>
            <LinkRow
              icon={Trophy}
              title="Top host ranking"
              subtitle="See the leading hosts today, this week and this month"
              onPress={() => navigation.navigate('Leaderboard')}
            />
            <LinkRow
              title={`Host level: ${d.category?.name || ''} · Level ${d.level}`}
              subtitle="Levels go up with gifts received; higher levels can charge more"
              onPress={() => navigation.navigate('HostCenter')}
              last
            />
          </Card>
          <Card title="Achievement badges">
            <View style={styles.badges}>
              {d.badges.map(b => (
                <View
                  key={b.key}
                  style={[styles.badge, b.earned && styles.badgeOn]}
                >
                  <Txt style={styles.badgeIcon}>{b.earned ? '🏅' : '🔒'}</Txt>
                  <Txt style={styles.badgeTitle}>{b.title}</Txt>
                  <Txt style={styles.badgeDesc}>{b.desc}</Txt>
                  {!b.earned && b.goal > 1 ? (
                    <Txt style={styles.badgeDesc}>
                      {count(b.value)} / {count(b.goal)}
                    </Txt>
                  ) : null}
                </View>
              ))}
            </View>
          </Card>
          <Card title="Rewards & targets">
            {targets.data?.items?.length ? (
              targets.data.items.map((t, i, arr) => (
                <View
                  key={t.id}
                  style={[styles.tx, i < arr.length - 1 && styles.border]}
                >
                  <View style={kit.row}>
                    <Txt style={[kit.strong, kit.flex]}>{t.title}</Txt>
                    <Txt style={kit.plus}>+{count(t.reward)} coins</Txt>
                  </View>
                  <Txt style={kit.muted}>
                    {t.period === 'weekly' ? 'Weekly' : 'Monthly'} ·{' '}
                    {t.metricLabel}: {count(t.progress)} / {count(t.goal)}{' '}
                    {t.unit} · ends {dateOnly(t.endsAt)}
                  </Txt>
                  <View style={styles.bar}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${Math.min(
                            100,
                            (t.progress / Math.max(1, t.goal)) * 100,
                          )}%`,
                        },
                      ]}
                    />
                  </View>
                  {t.claimed ? (
                    <Txt style={kit.muted}>Reward claimed ✓</Txt>
                  ) : t.done ? (
                    <Button
                      size="sm"
                      title="Claim reward"
                      onPress={() => claim(t)}
                    />
                  ) : null}
                </View>
              ))
            ) : (
              <Empty
                text={
                  targets.loading
                    ? 'Loading…'
                    : 'No targets right now. New daily, weekly and monthly rewards appear here.'
                }
              />
            )}
          </Card>
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  balance: {
    backgroundColor: colors.secondary,
    borderRadius: radius.lg,
    padding: 16,
  },
  balanceLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
    color: 'rgba(255,255,255,0.75)',
  },
  balanceValue: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    color: colors.white,
    marginBottom: 10,
  },
  balanceRow: { flexDirection: 'row', gap: 8 },
  balanceSmall: { fontFamily: fonts.bold, fontSize: 15, color: colors.white },
  total: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
  },
  chips: { flexDirection: 'row', gap: 8, paddingRight: 16 },
  chip: {
    paddingHorizontal: 13,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.text },
  userCode: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.textMuted,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginRight: 6,
    overflow: 'hidden',
  },
  chipTextOn: { color: colors.white },
  tx: { paddingVertical: 10, gap: 3 },
  pressed: { opacity: 0.6 },
  breakdown: { marginTop: 10 },
  rulesHead: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  border: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  status: { fontFamily: fonts.bold, fontSize: 12, textTransform: 'capitalize' },
  link: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.primary },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  verifiedTxt: { fontFamily: fonts.bold, fontSize: 13, color: colors.success },
  waiting: { fontFamily: fonts.bold, fontSize: 13, color: colors.warning },
  gap: { height: 12 },
  contact: { flexDirection: 'row', gap: 10, marginTop: 10 },
  contactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FCE8EF',
  },
  contactText: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.primary,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  badge: {
    width: '48.5%',
    borderRadius: radius.md,
    padding: 10,
    backgroundColor: colors.surfaceMuted,
    opacity: 0.75,
  },
  badgeOn: { backgroundColor: '#FFF6DB', opacity: 1 },
  badgeIcon: { fontSize: 20 },
  badgeTitle: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
    color: colors.text,
    marginTop: 2,
  },
  badgeDesc: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    color: colors.textMuted,
  },
  bar: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
    marginVertical: 4,
  },
  barFill: { height: 6, backgroundColor: colors.primary },
});
