import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, Ban, BadgeCheck, Building2, Download, IndianRupee, Layers, Pencil, Percent, PowerOff, RotateCcw, ShieldOff, Star, UserX } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { serverTable, useAdminEvent, useApi, usePaging } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import { canAccess } from '../../routes/nav'
import {
  Avatar,
  Badge,
  Button,
  Card,
  Confirm,
  DataTable,
  Empty,
  ErrorState,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Pending,
  Seg,
  Select,
  Setting,
  Stat,
  Status,
  Switch,
  Tabs,
  Who,
} from '../../components/ui'
import { CategoryChip } from '../../components/LevelChips'
import { TrendChart } from '../../components/charts'
import { categoryOf } from '../../utils/levels'
import { ago, date, dateTime, dayLabel, duration, exportCsv, inr, label, ms, num, pct } from '../../utils/format'

const capOf = (levels, level) => levels.find(l => l.level === level)?.maxRate ?? Infinity

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** Her own switches in the app, in words. */
const availabilityText = h => {
  if (h.dnd) return 'Do Not Disturb'
  if (h.busyMode) return 'Busy mode'
  const on = [h.callTypes?.video && 'video calls', h.callTypes?.voice && 'audio calls'].filter(Boolean)
  return `${on.length ? `Taking ${on.join(' and ')}` : 'Not taking calls'}${h.liveOn === false ? ' · live off' : ''}`
}

const callStatus = s => (s === 'ended' ? 'completed' : s === 'connected' || s === 'ringing' ? 'ongoing' : s)

function RateChips({ tiers, value, cap, onChange }) {
  return (
    <div className="a-row wrap" style={{ gap: 8 }}>
      {tiers.map(t => (
        <Button
          key={t}
          size="sm"
          variant={t === value ? 'primary' : 'secondary'}
          disabled={t > cap}
          title={t > cap ? 'Above this level’s max rate' : undefined}
          onClick={() => onChange(t)}
        >
          {t}
        </Button>
      ))}
    </div>
  )
}

function RatesModal({ open, host, tiers, cap, onClose, onSave }) {
  const [video, setVideo] = useState(host.rates.video)
  const [voice, setVoice] = useState(host.rates.voice)
  const changed = video !== host.rates.video || voice !== host.rates.voice
  return (
    <Modal
      open={open}
      title="Edit call prices"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!changed} onClick={() => onSave({ video, voice })}>
            Save prices
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <p className="a-muted">
          Level {host.level} hosts can charge up to <b className="a-strong">{cap} coins/min</b>. Higher tiers unlock as the host levels up.
        </p>
        <Field label={`Video call · ${video} coins/min`}>
          <RateChips tiers={tiers.video} value={video} cap={cap} onChange={setVideo} />
        </Field>
        <Field label={`Voice call · ${voice} coins/min`}>
          <RateChips tiers={tiers.voice} value={voice} cap={cap} onChange={setVoice} />
        </Field>
      </div>
    </Modal>
  )
}

function LevelModal({ open, host, levels, categories, onClose, onSave }) {
  // The server's level from gift coins received (before any override).
  const auto = host.autoLevel ?? host.level
  const [value, setValue] = useState(host.levelOverride ? String(host.level) : 'auto')
  const next = value === 'auto' ? auto : Number(value)
  const cap = capOf(levels, next)
  const clamps = host.rates.video > cap || host.rates.voice > cap
  return (
    <Modal
      open={open}
      title="Change level"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onSave(value === 'auto' ? null : next)}>
            Save level
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <Field
          label="Level"
          hint={`By gift coins received${host.giftCoins != null ? ` (${num(host.giftCoins)})` : ''} this host would be level ${auto} (${categoryOf(categories, auto)?.name || '—'}).`}
        >
          <Select
            value={value}
            onChange={e => setValue(e.target.value)}
            options={[
              { value: 'auto', label: `Automatic (level ${auto})` },
              ...levels.map(l => ({
                value: String(l.level),
                label: `Level ${l.level} override · ${categoryOf(categories, l.level)?.name || ''} · max ${l.maxRate} coins/min`,
              })),
            ]}
          />
        </Field>
        {clamps ? (
          <p className="a-warning a-small">
            Current prices are above level {next}’s cap of {cap} coins/min and will be lowered to fit.
          </p>
        ) : null}
      </div>
    </Modal>
  )
}

function AgencyModal({ open, host, agencies, onClose, onSave }) {
  const [value, setValue] = useState(host.agencyId || '')
  const options = agencies.filter(a => a.status === 'active' || a.id === host.agencyId)
  return (
    <Modal
      open={open}
      title="Agency"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={value === (host.agencyId || '')} onClick={() => onSave(value || null)}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Move host to" hint="Agencies take their cut from this host’s earnings from the next call onward.">
        <Select
          value={value}
          onChange={e => setValue(e.target.value)}
          options={[
            { value: '', label: 'Independent (no agency)' },
            ...options.map(a => ({ value: a.id, label: `${a.name} · ${a.code} · ${a.cut}% cut${a.status !== 'active' ? ' (suspended)' : ''}` })),
          ]}
        />
      </Field>
    </Modal>
  )
}

function EarningsModal({ open, host, onClose, onSave }) {
  const [mode, setMode] = useState('credit')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('Call billing correction')
  const n = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100)
  const over = mode === 'debit' && n > host.available
  return (
    <Modal
      open={open}
      title="Adjust earnings"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!n || over} onClick={() => onSave(mode === 'credit' ? n : -n, reason)}>
            {mode === 'credit' ? `Credit ${inr(n)}` : `Debit ${inr(n)}`}
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <Seg
          options={[
            { value: 'credit', label: 'Credit' },
            { value: 'debit', label: 'Debit' },
          ]}
          value={mode}
          onChange={setMode}
        />
        <Field label="Amount (₹)" hint={`Available balance: ${inr(host.available)}`} error={over ? 'More than the host’s available balance' : null}>
          <Input type="number" min="1" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} autoFocus />
        </Field>
        <Field label="Reason (shown in the audit log)">
          <Select
            value={reason}
            onChange={e => setReason(e.target.value)}
            options={[
              'Call billing correction',
              'Earning dispute resolved',
              'Missing gift credit',
              'Contest / event reward',
              'Fraudulent calls reversed',
              'Policy violation penalty',
              'Other',
            ]}
          />
        </Field>
      </div>
    </Modal>
  )
}

function CommissionModal({ open, current, onClose, onSave }) {
  const [mode, setMode] = useState(current == null ? 'normal' : 'custom')
  const [value, setValue] = useState(current == null ? '' : String(current))
  const n = Number(value)
  const bad = mode === 'custom' && (value === '' || !(n >= 0 && n <= 90))
  return (
    <Modal
      open={open}
      title="REBU commission for this host"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={bad} onClick={() => onSave(mode === 'normal' ? null : Math.round(n * 100) / 100)}>
            Save
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <Seg
          options={[
            { value: 'normal', label: 'Normal rules' },
            { value: 'custom', label: 'Her own %' },
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'normal' ? (
          <p className="a-muted">She pays the commission set in Economy &amp; commission, with her level discount.</p>
        ) : (
          <Field label="REBU commission (%)" hint="Taken from her calls, chats, gifts and tickets. Her agency’s cut still comes out of her share. 0–90." error={bad && value !== '' ? 'Enter 0 to 90' : null}>
            <Input type="number" min="0" max="90" step="0.5" value={value} onChange={e => setValue(e.target.value)} autoFocus affix="%" />
          </Field>
        )}
      </div>
    </Modal>
  )
}

const LOCKS = [
  { key: 'audio', live: 'voice', title: 'Audio calls', on: 'Users can call her for audio when she switches it on.', off: 'Turned off by REBU. She can’t switch it back on.' },
  { key: 'video', live: 'video', title: 'Video calls', on: 'Users can call her for video when she switches it on.', off: 'Turned off by REBU. She can’t switch it back on.' },
  { key: 'live', title: 'Live streaming', on: 'She can go live.', off: 'Turned off by REBU. She can’t go live.' },
]

function ControlsCard({ h, c, onToggle, onCommission, onRank }) {
  const now = h.callTypes || {}
  return (
    <Card title="Controls" subtitle="What this host is allowed to do. Turning something off stops it at once and tells her why.">
      {LOCKS.map(l => (
        <Setting
          key={l.key}
          title={l.title}
          description={
            c[l.key] ? (
              `${l.on}${l.live ? ` Right now she is ${now[l.live] ? 'taking' : 'not taking'} ${l.title.toLowerCase()}.` : ''}`
            ) : (
              <span style={{ color: 'var(--danger)' }}>{l.off}</span>
            )
          }
        >
          <Switch checked={c[l.key]} onChange={v => onToggle(l, v)} />
        </Setting>
      ))}
      {c.reason && (!c.audio || !c.video || !c.live) ? (
        <p className="a-small a-muted" style={{ margin: '4px 0 10px' }}>
          Reason she sees: “{c.reason}”
        </p>
      ) : null}
      <Setting
        title="REBU commission"
        description={c.commissionPct == null ? 'Normal rules from Economy & commission' : `${c.commissionPct}% on her calls, chats, gifts and tickets (her own rate)`}
      >
        <Button size="sm" icon={Percent} onClick={onCommission}>
          Change
        </Button>
      </Setting>
      <Setting title="Show in rankings" description={c.rankHidden ? 'Hidden from the app’s leaderboards and every host’s rank.' : 'She appears on leaderboards and in rank positions.'}>
        <Switch checked={!c.rankHidden} onChange={v => onRank(!v)} />
      </Setting>
    </Card>
  )
}

function WarningsCard({ warnings, onWarn }) {
  return (
    <Card
      title="Warnings"
      subtitle="Shown to her in Account status, with a notification."
      actions={
        <Button size="sm" icon={AlertTriangle} onClick={onWarn}>
          Send warning
        </Button>
      }
    >
      {warnings.length ? (
        <div className="a-stack" style={{ gap: 10 }}>
          {warnings.map((w, i) => (
            <div key={`${w.at}-${i}`} style={{ borderLeft: '3px solid var(--warning)', paddingLeft: 10 }}>
              <div>{w.message}</div>
              <div className="a-small a-muted">
                {w.by || 'REBU'} · {dateTime(w.at)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="a-muted">No warnings sent.</p>
      )}
    </Card>
  )
}

const PERF_PERIODS = [
  { value: 'day', label: 'Today' },
  { value: 'week', label: '7 days' },
  { value: 'month', label: '30 days' },
]

function PerformanceTab({ id }) {
  const [period, setPeriod] = useState('week')
  const res = useApi(`/admin/hosts/${id}/performance`, { period })
  const p = res.data
  return (
    <div className="a-stack">
      <div className="a-row between wrap">
        <Seg options={PERF_PERIODS} value={period} onChange={setPeriod} />
        {p ? (
          <span className="a-row" style={{ gap: 6 }}>
            <Star size={16} color="var(--coin)" fill="var(--coin)" />
            <b className="a-strong">{Number(p.rating).toFixed(1)}</b>
            <span className="a-muted">· {num(p.ratingCount)} ratings</span>
          </span>
        ) : null}
      </div>
      <Pending res={res}>
        {p => (
          <>
            <div className="a-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
              <Stat label="Audio calls" value={num(p.totals.audioCalls)} />
              <Stat label="Video calls" value={num(p.totals.videoCalls)} />
              <Stat label="Call minutes" value={num(p.totals.minutes)} />
              <Stat label="Live" value={`${p.totals.liveHours} h`} sub={`${num(p.totals.lives)} streams`} />
              <Stat label="Gifts" value={num(p.totals.gifts)} />
              <Stat label="Earned" value={inr(p.totals.earnings)} sub="net, after commission" />
            </div>
            {p.series.length > 1 ? (
              <Card title="Calls per day">
                <TrendChart
                  type="bar"
                  data={p.series.map(d => ({ ...d, label: dayLabel(d.date) }))}
                  series={[
                    { key: 'audioCalls', label: 'Audio' },
                    { key: 'videoCalls', label: 'Video' },
                  ]}
                  height={220}
                />
              </Card>
            ) : null}
            <Card padded={false} title="Day by day">
              <DataTable
                rows={[...p.series].reverse()}
                rowKey={d => d.date}
                pageSize={31}
                columns={[
                  { key: 'date', label: 'Day', render: d => <span className="a-nowrap">{dayLabel(d.date)}</span> },
                  { key: 'audioCalls', label: 'Audio calls', align: 'right', render: d => num(d.audioCalls) },
                  { key: 'videoCalls', label: 'Video calls', align: 'right', render: d => num(d.videoCalls) },
                  { key: 'minutes', label: 'Minutes', align: 'right', render: d => num(d.minutes) },
                  { key: 'lives', label: 'Live', align: 'right', render: d => (d.lives ? `${d.liveMinutes} min · ${d.lives}×` : '—') },
                  { key: 'gifts', label: 'Gifts', align: 'right', render: d => num(d.gifts) },
                  { key: 'earnings', label: 'Earned', align: 'right', render: d => <b className="a-strong">{inr(d.earnings)}</b> },
                ]}
              />
            </Card>
            <Card title="Latest ratings">
              {p.reviews.length ? (
                p.reviews.map((r, i) => (
                  <div key={`${r.at}-${i}`} className="a-list-row">
                    <span className="a-row" style={{ gap: 4, minWidth: 54 }}>
                      <Star size={14} color="var(--coin)" fill="var(--coin)" />
                      {r.rating}
                    </span>
                    <span style={{ flex: 1 }}>
                      {r.from} <span className="a-muted">· {label(r.type)} call</span>
                    </span>
                    <span className="a-small a-muted a-nowrap">{ago(r.at)}</span>
                  </div>
                ))
              ) : (
                <p className="a-muted">No ratings yet.</p>
              )}
            </Card>
          </>
        )}
      </Pending>
    </div>
  )
}

const ST_STATUS = { settled: null, review: 'On hold', reversed: 'Reversed', requested: 'Requested', processing: 'Processing', paid: 'Paid', rejected: 'Rejected' }

/** Every earning and payout, newest first, with what she had after each. */
function StatementTab({ id, name }) {
  const toast = useToast()
  const pg = usePaging({}, 25)
  const res = useApi(`/admin/hosts/${id}/statement`, pg.query)
  const t = res.data?.totals
  const exportAll = async () => {
    try {
      const out = []
      for (let page = 1; page <= 100; page += 1) {
        const r = await api.get(`/admin/hosts/${id}/statement`, { page, limit: 100 })
        out.push(...r.items)
        if (page >= r.pages) break
      }
      exportCsv(`rebu-statement-${name.replace(/\W+/g, '-').toLowerCase()}.csv`, out, [
        { label: 'Date', value: r => new Date(r.at).toISOString() },
        { label: 'Item', value: r => r.title },
        { label: 'Details', value: r => r.sub },
        { label: 'Coins', value: r => r.coins ?? '' },
        { label: 'Gross (INR)', value: r => r.gross ?? '' },
        { label: 'REBU commission (INR)', value: r => r.commission ?? '' },
        { label: 'Commission %', value: r => r.commissionPct ?? '' },
        { label: 'Agency cut (INR)', value: r => r.agency ?? '' },
        { label: 'Amount (INR)', value: r => r.amount },
        { label: 'Balance after (INR)', value: r => r.balance },
        { label: 'Status', value: r => r.status },
      ])
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <div className="a-stack">
      {t ? (
        <div className="a-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Stat label="Users paid" value={`${num(t.coins)} coins`} sub={`${inr(t.gross)} gross`} />
          <Stat label="REBU commission" value={inr(t.commission)} />
          <Stat label="Agency cut" value={inr(t.agency)} />
          <Stat label="She earned" value={inr(t.earned)} sub="net, all time" />
          <Stat label="Withdrawn" value={inr(t.withdrawn)} sub="paid or on the way" />
          <Stat label="Balance" value={inr(t.balance)} sub={t.onHold ? `${inr(t.onHold)} on hold` : 'nothing on hold'} />
        </div>
      ) : null}
      <Card
        padded={false}
        title="Statement"
        subtitle="Gross − REBU commission − agency cut = her amount. Reversed earnings and rejected payouts don’t change the balance."
        actions={
          <Button size="sm" icon={Download} disabled={!res.data?.total} onClick={exportAll}>
            Export CSV
          </Button>
        }
      >
        <DataTable
          rows={res.data?.items}
          {...serverTable(pg, res)}
          columns={[
            { key: 'at', label: 'Date', render: r => <span className="a-nowrap">{dateTime(r.at)}</span> },
            {
              key: 'title',
              label: 'Item',
              render: r => (
                <span style={{ display: 'block', minWidth: 190 }}>
                  <b className="a-strong">{r.title}</b>
                  {r.sub ? <span className="a-small a-muted" style={{ display: 'block' }}>{r.sub}</span> : null}
                </span>
              ),
            },
            { key: 'coins', label: 'Coins', align: 'right', render: r => (r.coins != null ? num(r.coins) : '') },
            { key: 'gross', label: 'Gross', align: 'right', render: r => (r.gross != null ? inr(r.gross) : '') },
            {
              key: 'commission',
              label: 'Commission',
              align: 'right',
              render: r => (r.commission != null ? <span className="a-nowrap">−{inr(r.commission)}{r.commissionPct != null ? <span className="a-muted"> · {r.commissionPct}%</span> : null}</span> : ''),
            },
            { key: 'agency', label: 'Agency', align: 'right', render: r => (r.agency ? `−${inr(r.agency)}` : '') },
            {
              key: 'amount',
              label: 'Amount',
              align: 'right',
              render: r => (
                <b className={r.amount < 0 ? 'a-strong' : 'a-strong a-success'} style={r.counts ? undefined : { textDecoration: 'line-through', opacity: 0.6 }}>
                  {r.amount > 0 ? '+' : r.amount < 0 ? '−' : ''}
                  {inr(Math.abs(r.amount))}
                </b>
              ),
            },
            { key: 'balance', label: 'Balance', align: 'right', render: r => inr(r.balance) },
            { key: 'status', label: '', render: r => (ST_STATUS[r.status] ? <Badge tone={r.status === 'review' || r.status === 'requested' || r.status === 'processing' ? 'warning' : r.status === 'paid' ? 'success' : 'neutral'}>{ST_STATUS[r.status]}</Badge> : null) },
          ]}
          empty={<Empty title="Nothing yet" text="Her earnings and payouts will show here." />}
        />
      </Card>
    </div>
  )
}

export default function HostDetailPage() {
  const { id } = useParams()
  const res = useApi(`/admin/hosts/${id}`)
  const { reload } = res
  // She edited her profile or availability, or another admin changed something.
  useAdminEvent('user:updated', useCallback(p => p?.id === id && reload(), [id, reload]))
  if (res.error?.status === 404 || res.error?.status === 400) {
    return (
      <>
        <PageHeader crumbs={[{ label: 'Hosts', to: '/admin/hosts' }, { label: 'Not found' }]} title="Host not found" />
        <Card>
          <Empty icon={UserX} title="Host not found" text={`No host with ID ${id}. It may have been removed.`} />
          <div className="a-row" style={{ justifyContent: 'center' }}>
            <Link to="/admin/hosts" className="a-btn secondary">
              Back to hosts
            </Link>
          </div>
        </Card>
      </>
    )
  }
  return <Pending res={res}>{d => <HostDetail d={d} reload={res.reload} />}</Pending>
}

function HostDetail({ d, reload }) {
  const { db, me } = useStore()
  const toast = useToast()
  const [tab, setTab] = useState('overview')
  const [modal, setModal] = useState(null) // rates | level | agency | earnings | suspend | ban | offline | commission | warn | lock
  const [lock, setLock] = useState(null) // the switch being turned off, waiting for a reason
  const h = d.host
  const id = h.id
  const canAudit = canAccess(me, 'audit')
  const historyRes = useApi(canAudit && tab === 'history' ? '/admin/audit' : null, { target: id, limit: 50 })
  const history = historyRes.data?.items || []
  const agenciesRes = useApi(modal === 'agency' ? '/admin/agencies' : null, { limit: 100 })

  const calls = d.calls.map(c => ({ ...c, status: callStatus(c.status), ts: c.connectedAt || c.createdAt, coins: c.chargedCoins || 0, hostNet: c.hostNet || 0 }))
  const lives = d.lives.map(l => ({ ...l, startedAt: l.startedAt || l.createdAt }))
  const payouts = d.withdrawals.map(w => ({ ...w, ts: w.createdAt }))
  const reports = d.reports.map(r => ({ ...r, ts: r.createdAt, reporter: { id: String(r.reporter), name: r.reporterName || 'User', avatar: null } }))

  const levels = db.config.hostLevels
  const categories = db.config.hostCategories
  const category = categoryOf(categories, h.level)
  const cap = capOf(levels, h.level)
  const agency = d.agency
  const close = () => setModal(null)

  // Run an API action; toast, refetch, close the modal on success.
  const run = async (fn, ok) => {
    try {
      await fn()
      toast(ok)
      close()
      reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const c = h.controls || { audio: true, video: true, live: true, reason: '', commissionPct: null, rankHidden: false }
  const setControls = (body, ok) => run(() => api.patch(`/admin/hosts/${id}/controls`, body), ok)
  const onToggle = (l, on) => {
    if (on) setControls({ [l.key]: true }, `${l.title} turned back on`)
    else {
      setLock(l)
      setModal('lock')
    }
  }
  const locked = LOCKS.filter(l => !c[l.key])

  const setStatus = (status, reason) =>
    run(() => api.post(`/admin/hosts/${id}/status`, { status, reason: reason || undefined }), `${h.name} is now ${status}`)

  const paidOut = payouts.filter(w => w.status === 'paid').reduce((n, w) => n + w.net, 0)
  const callNet = calls.reduce((n, c) => n + (c.hostNet || 0), 0)

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Hosts', to: '/admin/hosts' }, { label: h.name }]}
        title={
          <span className="a-row" style={{ gap: 14 }}>
            <Avatar src={h.avatar} name={h.name} size={52} />
            <span>
              <span className="a-row" style={{ gap: 8 }}>
                {h.name}
                {h.verified ? <BadgeCheck size={20} color="var(--info)" /> : null}
              </span>
              <span className="a-row wrap" style={{ gap: 8, marginTop: 4, fontSize: 13, fontWeight: 600 }}>
                <span className="a-mono a-muted" title={h.id}>
                  ID {h.hostId || h.id}
                </span>
                <Status value={h.status} />
                <CategoryChip category={category} suffix={`· Lv ${h.level}${h.levelOverride ? ' · override' : ''}`} />
                {h.status === 'active' ? <Status value={h.online ? 'online' : 'offline'} /> : null}
              </span>
            </span>
          </span>
        }
        actions={
          <>
            {canAccess(me, 'users') ? (
              <Link to={`/admin/users/${id}`} className="a-btn secondary">
                User account
              </Link>
            ) : null}
            {h.online ? (
              <Button icon={PowerOff} onClick={() => setModal('offline')}>
                Force offline
              </Button>
            ) : null}
            <Button icon={IndianRupee} onClick={() => setModal('earnings')}>
              Adjust earnings
            </Button>
            {h.status === 'active' ? (
              <>
                <Button icon={ShieldOff} onClick={() => setModal('suspend')}>
                  Suspend
                </Button>
                <Button variant="soft-danger" icon={Ban} onClick={() => setModal('ban')}>
                  Ban
                </Button>
              </>
            ) : (
              <Button variant="primary" icon={RotateCcw} onClick={() => setModal('reactivate')}>
                Reactivate
              </Button>
            )}
          </>
        }
      />

      {h.status !== 'active' && h.statusReason ? (
        <div className="a-card" style={{ padding: 14, marginBottom: 16, background: 'var(--danger-soft)', borderColor: 'transparent', boxShadow: 'none' }}>
          <b className="a-danger">{label(h.status)}</b>
          <span className="a-muted"> — {h.statusReason}</span>
        </div>
      ) : null}

      {locked.length ? (
        <div className="a-card" style={{ padding: 14, marginBottom: 16, background: 'var(--warning-soft)', borderColor: 'transparent', boxShadow: 'none' }}>
          <b className="a-warning">Turned off by REBU: {locked.map(l => l.title.toLowerCase()).join(', ')}</b>
          {c.reason ? <span className="a-muted"> — {c.reason}</span> : null}
        </div>
      ) : null}

      <div className="a-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginBottom: 20 }}>
        <Stat label="Lifetime earned" value={inr(h.lifetime)} sub="net of commission" />
        <Stat label="Available" value={inr(h.available)} icon={IndianRupee} sub={`${inr(paidOut)} paid out`} />
        {h.giftCoins != null ? <Stat label="Gift coins received" value={num(h.giftCoins)} sub={`level ${h.level}${category ? ` · ${category.name}` : ''}`} /> : null}
        <Stat label="Call minutes" value={num(h.callMinutes)} sub={`${num(calls.length)} recent calls`} />
        <Stat label="Rating" value={Number(h.rating || 0).toFixed(1)} icon={Star} sub={`${num(h.followers)} followers · ${num(h.ratingCount)} ratings`} />
        <Stat label="Answer rate" value={h.answerRate == null ? '—' : pct(h.answerRate)} sub={h.answerRate == null ? 'no calls rang in 30 days' : 'of calls that rang · 30 days'} />
        <Stat label="Last 30 days" value={inr(d.earnings.last30)} sub={d.balance.onHold ? `${inr(d.balance.onHold)} on hold` : 'net earnings'} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'performance', label: 'Performance' },
          { value: 'statement', label: 'Statement' },
          { value: 'calls', label: 'Calls', count: calls.length },
          { value: 'lives', label: 'Lives', count: lives.length },
          { value: 'payouts', label: 'Payouts', count: payouts.length },
          { value: 'reports', label: 'Reports', count: reports.length },
          ...(canAudit ? [{ value: 'history', label: 'Admin history' }] : []),
        ]}
      />

      {tab === 'overview' ? (
        <div className="a-grid side">
          <div className="a-stack">
            <Card
              title="Profile"
              actions={
                h.profileEdit?.status === 'pending' ? (
                  <Link to="/admin/host-applications?tab=edits" className="a-btn sm secondary">
                    Changes waiting for approval
                  </Link>
                ) : h.profileEdit?.status === 'rejected' ? (
                  <Badge tone="danger">Last change rejected</Badge>
                ) : null
              }
            >
              <dl className="a-dl">
                <dt>Phone</dt>
                <dd>{h.phone}</dd>
                <dt>Gender · age</dt>
                <dd>
                  {h.gender || '—'} · {h.age ?? '—'}
                </dd>
                <dt>City</dt>
                <dd>{h.city || '—'}</dd>
                <dt>Languages</dt>
                <dd>{(h.languages || []).join(', ') || '—'}</dd>
                <dt>Bio</dt>
                <dd>{h.bio || <span className="a-faint">No bio</span>}</dd>
                <dt>Availability</dt>
                <dd>{availabilityText(h)}</dd>
                <dt>Working hours</dt>
                <dd>{h.schedule ? `${h.schedule.days.map(x => DAYS[x]).join(', ')} · ${h.schedule.start}–${h.schedule.end}` : 'Not set'}</dd>
                <dt>Joined</dt>
                <dd>
                  {date(h.joined)} <span className="a-muted">· {ago(h.joined)}</span>
                </dd>
                <dt>ID</dt>
                <dd>{h.idType ? `${h.idType} ····${h.idLast4 || ''}` : '—'}</dd>
                <dt>Payout</dt>
                <dd>{d.payoutMethods.map(m => m.label).join(', ') || '—'}</dd>
                <dt>KYC</dt>
                <dd>
                  <Link to={`/admin/host-kyc/${h.id}`} className="a-row" style={{ gap: 8 }}>
                    {d.kyc?.status === 'verified' ? (
                      <Badge tone="success">Verified</Badge>
                    ) : d.kyc?.status === 'pending' ? (
                      <Badge tone="warning">Waiting to be checked</Badge>
                    ) : d.kyc?.status === 'rejected' ? (
                      <Badge tone="danger">Sent back</Badge>
                    ) : (
                      <Badge tone="neutral">Not sent</Badge>
                    )}
                    {d.kyc?.bank?.last4 ? <span className="a-mono a-small">••{d.kyc.bank.last4}</span> : null}
                  </Link>
                </dd>
                <dt>Verified</dt>
                <dd>{h.verified ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Not verified</Badge>}</dd>
              </dl>
            </Card>
            <Card title="Photos" subtitle={`${(h.photos || []).length} profile photos`}>
              {(h.photos || []).length ? (
                <div className="a-grid c3">
                  {h.photos.map(p => (
                    <a key={p} href={p} target="_blank" rel="noreferrer">
                      <img src={p} alt="" className="a-thumb" loading="lazy" style={{ width: '100%', aspectRatio: '3 / 4', display: 'block' }} />
                    </a>
                  ))}
                </div>
              ) : (
                <Empty title="No photos" />
              )}
            </Card>
          </div>
          <div className="a-stack">
            <ControlsCard h={h} c={c} onToggle={onToggle} onCommission={() => setModal('commission')} onRank={hidden => setControls({ rankHidden: hidden }, hidden ? 'Hidden from rankings' : 'Shown in rankings')} />
            <Card
              title="Call prices"
              subtitle={`Level ${h.level}${category ? ` · ${category.name}` : ''} cap: ${cap} coins/min`}
              actions={
                <Button size="sm" icon={Pencil} onClick={() => setModal('rates')}>
                  Edit
                </Button>
              }
            >
              <dl className="a-dl">
                <dt>Video</dt>
                <dd>{h.rates.video} coins/min</dd>
                <dt>Voice</dt>
                <dd>{h.rates.voice} coins/min</dd>
                <dt>Level</dt>
                <dd className="a-row wrap" style={{ gap: 8 }}>
                  <CategoryChip category={category} suffix={`· Lv ${h.level}${h.levelOverride ? ' · override' : ''}`} />
                  <Button size="sm" variant="ghost" icon={Layers} onClick={() => setModal('level')}>
                    Change
                  </Button>
                </dd>
              </dl>
            </Card>
            <Card
              title="Agency"
              actions={
                <Button size="sm" icon={Building2} onClick={() => setModal('agency')}>
                  {agency ? 'Change' : 'Assign'}
                </Button>
              }
            >
              {agency ? (
                <dl className="a-dl">
                  <dt>Name</dt>
                  <dd>
                    {agency.name} <Status value={agency.status} />
                  </dd>
                  <dt>Code</dt>
                  <dd className="a-mono">{agency.code}</dd>
                  <dt>Owner</dt>
                  <dd>{agency.owner || '—'}</dd>
                  <dt>Contact</dt>
                  <dd>{agency.phone || '—'}</dd>
                  <dt>Agency cut</dt>
                  <dd>{agency.cut}%</dd>
                </dl>
              ) : (
                <p className="a-muted">Independent host — keeps the full host share with no agency cut.</p>
              )}
            </Card>
            <WarningsCard warnings={h.warnings || []} onWarn={() => setModal('warn')} />
          </div>
        </div>
      ) : null}

      {tab === 'performance' ? <PerformanceTab id={id} /> : null}
      {tab === 'statement' ? <StatementTab id={id} name={h.name} /> : null}

      {tab === 'calls' ? (
        <Card padded={false} subtitle={`${inr(callNet)} host net across ${num(calls.length)} calls`}>
          <DataTable
            rows={calls}
            initialSort={{ key: 'ts', dir: 'desc' }}
            columns={[
              { key: 'user', label: 'User', render: c => <Who src={c.user?.avatar} name={c.user?.name || 'User'} sub={c.id} to={canAccess(me, 'users') ? `/admin/users/${c.user?.id}` : undefined} /> },
              { key: 'type', label: 'Type', render: c => label(c.type) },
              { key: 'ts', label: 'When', sort: c => c.ts, render: c => <span className="a-nowrap">{dateTime(c.ts)}</span> },
              { key: 'duration', label: 'Duration', align: 'right', sort: c => c.duration || 0, render: c => duration(c.duration) },
              { key: 'rate', label: 'Rate', align: 'right', render: c => `${c.rate}/min` },
              { key: 'coins', label: 'Coins', align: 'right', sort: c => c.coins, render: c => num(c.coins) },
              { key: 'hostNet', label: 'Host net', align: 'right', sort: c => c.hostNet, render: c => <b className="a-strong">{inr(c.hostNet)}</b> },
              {
                key: 'status',
                label: 'Status',
                render: c => (
                  <span className="a-row" style={{ gap: 6 }}>
                    <Status value={c.refunded ? 'refunded' : c.status} />
                    {c.flagged ? <Badge tone="warning">Flagged</Badge> : null}
                  </span>
                ),
              },
            ]}
            empty={<Empty title="No calls yet" />}
          />
        </Card>
      ) : null}

      {tab === 'lives' ? (
        <Card padded={false}>
          <DataTable
            rows={lives}
            initialSort={{ key: 'startedAt', dir: 'desc' }}
            columns={[
              {
                key: 'title',
                label: 'Stream',
                render: l => (
                  <span className="a-row">
                    {l.cover ? <img src={l.cover} alt="" className="a-thumb" style={{ width: 44, height: 44 }} loading="lazy" /> : null}
                    <span>
                      <b className="a-strong">{l.title || 'Untitled'}</b>
                      <span className="a-small a-muted" style={{ display: 'block' }}>
                        {l.id}
                      </span>
                    </span>
                  </span>
                ),
              },
              { key: 'mode', label: 'Mode', render: l => <Badge tone={l.mode === 'premium' ? 'violet' : 'neutral'}>{label(l.mode)}{l.ticket ? ` · ${l.ticket} coins` : ''}</Badge> },
              { key: 'startedAt', label: 'Started', sort: l => l.startedAt, render: l => <span className="a-nowrap">{dateTime(l.startedAt)}</span> },
              { key: 'length', label: 'Length', align: 'right', render: l => (l.endedAt ? duration((ms(l.endedAt) - ms(l.startedAt)) / 1000) : <span className="a-muted">ongoing</span>) },
              { key: 'peak', label: 'Peak viewers', align: 'right', sort: l => l.peak, render: l => num(l.peak) },
              { key: 'diamonds', label: 'Diamonds', align: 'right', sort: l => l.diamonds, render: l => num(l.diamonds) },
              { key: 'status', label: 'Status', render: l => <Status value={l.status} /> },
            ]}
            empty={<Empty title="No live streams yet" />}
          />
        </Card>
      ) : null}

      {tab === 'payouts' ? (
        <Card padded={false}>
          <DataTable
            rows={payouts}
            initialSort={{ key: 'ts', dir: 'desc' }}
            columns={[
              { key: 'id', label: 'Request', render: w => <span className="a-mono">{w.id.slice(-8)}</span> },
              { key: 'ts', label: 'Requested', sort: w => w.ts, render: w => <span className="a-nowrap">{dateTime(w.ts)}</span> },
              { key: 'amount', label: 'Amount', align: 'right', sort: w => w.amount, render: w => inr(w.amount) },
              {
                key: 'tds',
                label: 'TDS',
                align: 'right',
                render: w => <span className="a-muted">{w.tds > 0 || w.transferFee > 0 || !w.fee ? inr(w.tds || 0) : '—'}</span>,
              },
              {
                key: 'transferFee',
                label: 'Transfer fee',
                align: 'right',
                render: w => <span className="a-muted">{inr(w.tds > 0 || w.transferFee > 0 ? w.transferFee || 0 : w.fee || 0)}</span>,
              },
              { key: 'net', label: 'Net', align: 'right', sort: w => w.net, render: w => <b className="a-strong">{inr(w.net)}</b> },
              { key: 'method', label: 'Method', render: w => w.method?.label },
              {
                key: 'status',
                label: 'Status',
                render: w => (
                  <span>
                    <Status value={w.status} />
                    {w.eta?.text ? <span className="a-small a-muted" style={{ display: 'block' }}>Told: {w.eta.text}</span> : null}
                    {w.receipt?.status ? (
                      <span className={`a-small ${w.receipt.status === 'received' ? 'a-muted' : 'a-danger'}`} style={{ display: 'block' }}>
                        {w.receipt.status === 'received' ? 'Host received it' : 'Host says not received'}
                      </span>
                    ) : null}
                    {w.utr ? <span className="a-small a-muted a-mono" style={{ display: 'block' }}>{w.utr}</span> : null}
                    {w.note ? <span className="a-small a-muted" style={{ display: 'block' }}>{w.note}</span> : null}
                  </span>
                ),
              },
            ]}
            empty={<Empty title="No withdrawals yet" />}
          />
        </Card>
      ) : null}

      {tab === 'reports' ? (
        <Card padded={false}>
          <DataTable
            rows={reports}
            initialSort={{ key: 'ts', dir: 'desc' }}
            columns={[
              {
                key: 'reason',
                label: 'Reason',
                render: r => (
                  <span>
                    <b className="a-strong">{r.reason}</b>
                    {r.details ? <span className="a-small a-muted" style={{ display: 'block' }}>{r.details}</span> : null}
                  </span>
                ),
              },
              { key: 'reporter', label: 'Reported by', render: r => <Who src={r.reporter.avatar} name={r.reporter.name} sub={r.reporter.id} size={30} to={canAccess(me, 'users') ? `/admin/users/${r.reporter.id}` : undefined} /> },
              { key: 'ts', label: 'When', sort: r => r.ts, render: r => <span className="a-nowrap">{ago(r.ts)}</span> },
              { key: 'priority', label: 'Priority', render: r => <Status value={r.priority} /> },
              {
                key: 'status',
                label: 'Status',
                render: r => (
                  <span>
                    <Status value={r.status} />
                    {r.action ? <span className="a-small a-muted" style={{ display: 'block' }}>{r.action}</span> : null}
                  </span>
                ),
              },
            ]}
            empty={<Empty title="No reports against this host" />}
          />
        </Card>
      ) : null}

      {tab === 'history' ? (
        <Card padded={false}>
          {historyRes.error ? (
            <ErrorState error={historyRes.error} onRetry={historyRes.reload} />
          ) : historyRes.data === undefined ? (
            <Loading />
          ) : history.length === 0 ? (
            <Empty title="No admin actions yet" />
          ) : (
            history.map(a => (
              <div key={a.id} className="a-list-row">
                <span style={{ flex: 1 }}>
                  <b className="a-strong">{a.action}</b>
                  <span className="a-small a-muted" style={{ display: 'block' }}>
                    by {a.admin}
                  </span>
                </span>
                <span className="a-small a-muted a-nowrap">{dateTime(a.ts)}</span>
              </div>
            ))
          )}
        </Card>
      ) : null}

      <RatesModal
        key={modal === 'rates' ? 'r-open' : 'r-closed'}
        open={modal === 'rates'}
        host={h}
        tiers={db.config.rateTiers}
        cap={cap}
        onClose={close}
        onSave={rates => run(() => api.patch(`/admin/hosts/${id}`, { rates }), 'Call prices updated')}
      />
      <LevelModal
        key={modal === 'level' ? 'l-open' : 'l-closed'}
        open={modal === 'level'}
        host={h}
        levels={levels}
        categories={categories}
        onClose={close}
        onSave={levelOverride =>
          run(() => api.patch(`/admin/hosts/${id}`, { levelOverride }), levelOverride ? `Level set to ${levelOverride}` : 'Level set to automatic')
        }
      />
      <AgencyModal
        key={modal === 'agency' ? `a-open-${agenciesRes.data ? 1 : 0}` : 'a-closed'}
        open={modal === 'agency'}
        host={h}
        agencies={agenciesRes.data?.items || (agency ? [agency] : [])}
        onClose={close}
        onSave={agencyId => {
          const to = agenciesRes.data?.items.find(a => a.id === agencyId)
          run(() => api.patch(`/admin/hosts/${id}`, { agencyId }), to ? `Moved to ${to.name}` : 'Host is now independent')
        }}
      />
      <CommissionModal
        key={modal === 'commission' ? 'c-open' : 'c-closed'}
        open={modal === 'commission'}
        current={c.commissionPct}
        onClose={close}
        onSave={commissionPct => setControls({ commissionPct }, commissionPct == null ? 'Commission back to normal rules' : `Commission set to ${commissionPct}%`)}
      />
      <Confirm
        open={modal === 'lock' && !!lock}
        title={lock ? `Turn off ${lock.title.toLowerCase()} for ${h.name}?` : ''}
        message={
          lock?.key === 'live'
            ? 'She can’t start a live stream until you turn it back on. A stream she is in now keeps running; end it from Lives if needed.'
            : 'Ringing calls of this type stop reaching her and she can’t switch it back on herself. She gets a notification with your reason.'
        }
        confirmLabel="Turn off"
        danger
        reason
        reasonLabel="Reason (she sees this)"
        onClose={close}
        onConfirm={reason => setControls({ [lock.key]: false, reason }, `${lock.title} turned off`)}
      />
      <Confirm
        open={modal === 'warn'}
        title={`Send a warning to ${h.name}`}
        message="She gets a notification and sees it in Account status. Warnings stay on her record."
        confirmLabel="Send warning"
        reason
        reasonLabel="Message (at least 5 characters)"
        onClose={close}
        onConfirm={message => run(() => api.post(`/admin/hosts/${id}/warn`, { message }), 'Warning sent')}
      />
      <EarningsModal
        key={modal === 'earnings' ? 'e-open' : 'e-closed'}
        open={modal === 'earnings'}
        host={h}
        onClose={close}
        onSave={(delta, reason) =>
          run(() => api.post(`/admin/hosts/${id}/earnings`, { amount: delta, reason }), `${delta > 0 ? 'Credited' : 'Debited'} ${inr(Math.abs(delta))}`)
        }
      />
      <Confirm
        open={modal === 'offline'}
        title={`Force ${h.name} offline?`}
        message="Any ringing calls are cancelled and the host disappears from For You until they go online again."
        confirmLabel="Force offline"
        onClose={close}
        onConfirm={() => run(() => api.post(`/admin/hosts/${id}/force-offline`), `${h.name} is now offline`)}
      />
      <Confirm
        open={modal === 'suspend'}
        title={`Suspend ${h.name}?`}
        message="The host goes offline, can’t take calls or go live, and can’t withdraw until reactivated."
        confirmLabel="Suspend host"
        danger
        reason
        reasonLabel="Reason (shown to the host)"
        onClose={close}
        onConfirm={reason => setStatus('suspended', reason)}
      />
      <Confirm
        open={modal === 'ban'}
        title={`Ban ${h.name}?`}
        message="Banned hosts are removed from REBU permanently. Pending earnings are held for review."
        confirmLabel="Ban host"
        danger
        reason
        reasonLabel="Reason (shown to the host)"
        onClose={close}
        onConfirm={reason => setStatus('banned', reason)}
      />
      <Confirm
        open={modal === 'reactivate'}
        title={`Reactivate ${h.name}?`}
        message="The host can go online, take calls and withdraw again."
        confirmLabel="Reactivate"
        reason
        reasonLabel="Reason (for the audit log)"
        onClose={close}
        onConfirm={reason => setStatus('active', reason)}
      />
    </>
  )
}
