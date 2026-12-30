import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Banknote, Check, CircleCheck, Clock, Download, Eye, Hourglass, Landmark, Send, Smartphone, TriangleAlert, X } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { serverTable, useAdminEvent, useApi, usePaging } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import {
  Badge,
  Button,
  Card,
  Confirm,
  DataTable,
  Drawer,
  Empty,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Stat,
  Status,
  Tabs,
  Who,
} from '../../components/ui'
import WithdrawalRules from './WithdrawalRules'
import { ago, dateTime, exportCsv, inr, label, ms, num, pct } from '../../utils/format'

const DAY = 86400000
const STATUSES = ['requested', 'processing', 'not_received', 'paid', 'rejected']

const missing = w => ['processing', 'paid'].includes(w.status) && w.receipt?.status === 'not_received'

/** What the host answered in the app. */
function Receipt({ w }) {
  if (w.receipt?.status === 'received') return <Badge tone="success">Received</Badge>
  if (w.receipt?.status === 'not_received') return <Badge tone="danger">Not received</Badge>
  if (w.eta?.text && ['processing', 'paid'].includes(w.status)) return <Badge tone="warning">Waiting for host</Badge>
  return <span className="a-muted">—</span>
}

function hours(ms) {
  const h = ms / 3600000
  return h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`
}

function NameCheck({ ok }) {
  return ok ? <Badge tone="success">Name matches</Badge> : <Badge tone="danger">Check name</Badge>
}

function MethodCell({ m }) {
  const Icon = m.kind === 'upi' ? Smartphone : Landmark
  return (
    <span className="a-row" style={{ gap: 8, alignItems: 'flex-start' }}>
      <Icon size={16} className="a-muted" style={{ marginTop: 2, flexShrink: 0 }} />
      <span style={{ minWidth: 0 }}>
        <span className="a-strong a-nowrap" style={{ display: 'block' }}>
          {m.label}
        </span>
        <span className="a-small a-muted">{m.holder}</span>
      </span>
    </span>
  )
}

function TimelineItem({ on, title, sub }) {
  return (
    <div className="a-tl-item">
      <span className={`a-tl-dot ${on ? 'on' : ''}`} />
      <div>
        <b className={on ? 'a-strong' : 'a-faint'}>{title}</b>
        {sub ? <div className="a-small a-muted">{sub}</div> : null}
      </div>
    </div>
  )
}

const etaText = (from, to, unit) => `${from === to ? to : `${from}–${to}`} ${to === 1 ? unit.slice(0, -1) : unit}`

/** Approving always needs the time the host is told to expect the money in. */
function ApproveModal({ title, message, busy, onClose, onSave }) {
  const [from, setFrom] = useState('2')
  const [to, setTo] = useState('3')
  const [unit, setUnit] = useState('hours')
  const a = Number(from)
  const b = Number(to)
  const whole = n => Number.isInteger(n) && n >= 1 && n <= 999
  const error = !whole(a) || !whole(b) ? 'Enter whole numbers from 1 to 999' : b < a ? 'The second number must be the same or higher' : null
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Check} disabled={!!error || busy} onClick={() => onSave({ from: a, to: b, unit })}>
            Approve
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <p className="a-muted">{message}</p>
        <div className="a-grid c3">
          <Field label="From">
            <Input type="number" min={1} value={from} onChange={e => setFrom(e.target.value)} autoFocus />
          </Field>
          <Field label="To">
            <Input type="number" min={1} value={to} onChange={e => setTo(e.target.value)} />
          </Field>
          <Field label="Unit">
            <Select
              value={unit}
              onChange={e => setUnit(e.target.value)}
              options={[
                { value: 'hours', label: 'Hours' },
                { value: 'days', label: 'Days' },
              ]}
            />
          </Field>
        </div>
        {error ? (
          <span className="a-danger a-small">{error}</span>
        ) : (
          <p className="a-small">
            The host sees: <b className="a-strong">Approved by admin · expected in {etaText(a, b, unit)}</b>
          </p>
        )}
      </div>
    </Modal>
  )
}

function PaidModal({ w, onClose, onSave }) {
  const [utr, setUtr] = useState('')
  const clean = utr.trim().toUpperCase()
  const valid = /^[A-Z0-9]{6,30}$/.test(clean)
  return (
    <Modal
      open
      title="Mark as paid"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Check} disabled={!valid} onClick={() => onSave(clean)}>
            Mark paid
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <p className="a-muted">
          Send <b className="a-strong">{inr(w.net)}</b> to {w.method.label} ({w.method.holder}), then record the bank reference here.
        </p>
        <Field label="UTR / reference number" hint="6–30 letters or digits, as shown in the bank or UPI confirmation" error={clean && !valid ? 'Doesn’t look like a valid reference' : null}>
          <Input value={utr} onChange={e => setUtr(e.target.value)} placeholder="e.g. UTR412345678" autoFocus className="a-mono" />
        </Field>
      </div>
    </Modal>
  )
}

export default function WithdrawalsPage() {
  const { db, refreshCounts } = useStore()
  const toast = useToast()
  const [now] = useState(() => Date.now())
  const [params] = useSearchParams()
  const [view, setView] = useState('requests') // requests | rules
  const [tab, setTab] = useState(() => (STATUSES.includes(params.get('tab')) ? params.get('tab') : 'requested'))
  const [bulk, setBulk] = useState(null) // { ids, clear } waiting for a payout time
  const [account, setAccount] = useState(null) // { id, account } once revealed
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('all')
  const [openId, setOpenId] = useState(null)
  const [modal, setModal] = useState(null) // paid | reject | approve
  const [busy, setBusy] = useState(false)
  const { economy } = db.config

  const pg = usePaging({ status: tab, kind, q: q.trim() || undefined }, 20)
  const res = useApi('/admin/finance/withdrawals', pg.query)
  useAdminEvent('withdrawal:new', res.reload)
  const rows = res.data?.items || []
  const totals = res.data?.totals || {}
  const tot = st => totals[st] || { count: 0, amount: 0, net: 0 }

  // The latest paid payouts, for "paid this week" and time-to-pay.
  const paidRes = useApi('/admin/finance/withdrawals', { status: 'paid', limit: 100 })
  const paidList = paidRes.data?.items || []
  const paid7 = paidList.filter(w => w.paidAt && ms(w.paidAt) >= now - 7 * DAY)
  const timed = paidList.filter(w => w.paidAt)
  const avgPay = timed.length ? timed.reduce((n, w) => n + (ms(w.paidAt) - ms(w.ts)), 0) / timed.length : null

  // Name check: payout account holder vs the host's name on REBU.
  const nameOk = w => !w.method?.holder || !w.hostName || w.method.holder.trim().toLowerCase() === w.hostName.trim().toLowerCase()

  const detail = useApi(openId ? `/admin/finance/withdrawals/${openId}` : null)
  const w = openId ? detail.data?.withdrawal || rows.find(x => x.id === openId) || null : null
  const balance = detail.data?.balance || null
  const hostRes = useApi(w?.hostId ? `/admin/hosts/${w.hostId}` : null)
  const host = hostRes.data?.host || null

  useAdminEvent('withdrawal:receipt', () => {
    res.reload()
    paidRes.reload()
    detail.reload()
  })

  const refresh = () => {
    res.reload()
    paidRes.reload()
    detail.reload()
    refreshCounts()
  }

  const run = async (fn, done) => {
    setBusy(true)
    try {
      const r = await fn()
      toast(done(r))
      refresh()
      return true
    } catch (e) {
      toast(errorText(e), 'error')
      refresh()
      return false
    } finally {
      setBusy(false)
    }
  }

  const approveMany = (ids, eta) =>
    run(
      () => api.post('/admin/finance/withdrawals/bulk-approve', { ids, eta }),
      r => `${r.approved} withdrawal${r.approved === 1 ? '' : 's'} approved · moved to processing${r.skipped ? ` · ${r.skipped} skipped` : ''}`,
    )

  const approve = eta =>
    run(
      () => api.post(`/admin/finance/withdrawals/${w.id}/approve`, { eta }),
      r => `Approved · ${w.hostName} was told ${r.withdrawal.eta.text}`,
    )

  const reveal = async () => {
    try {
      const r = await api.post(`/admin/finance/withdrawals/${w.id}/account`)
      setAccount({ id: w.id, account: r.account })
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const markPaid = utr =>
    run(
      () => api.post(`/admin/finance/withdrawals/${w.id}/paid`, { utr }),
      () => `${inr(w.net)} marked paid to ${w.hostName}`,
    )

  const reject = reason =>
    run(
      () => api.post(`/admin/finance/withdrawals/${w.id}/reject`, { reason }),
      () => `Rejected · ${inr(w.amount)} returned to ${w.hostName}’s balance`,
    )

  const columns = [
    { key: 'id', label: 'ID', render: x => <span className="a-mono">{x.id}</span> },
    {
      key: 'host',
      label: 'Host',
      render: x => <Who src={x.hostAvatar} name={x.hostName} sub={x.hostId} size={32} to={`/admin/hosts/${x.hostId}`} />,
    },
    { key: 'amount', label: 'Amount', align: 'right', serverSort: 'amount', render: x => inr(x.amount) },
    {
      key: 'tds',
      label: 'TDS',
      align: 'right',
      render: x => <span className="a-muted">{x.tds > 0 || x.transferFee > 0 || !x.fee ? inr(x.tds || 0) : '—'}</span>,
    },
    {
      key: 'transferFee',
      label: 'Transfer fee',
      align: 'right',
      render: x => (
        <span className="a-muted" title={x.tds === 0 && x.transferFee === 0 && x.fee > 0 ? 'Legacy combined fee' : undefined}>
          {inr(x.tds > 0 || x.transferFee > 0 ? x.transferFee || 0 : x.fee || 0)}
        </span>
      ),
    },
    { key: 'net', label: 'Net payable', align: 'right', render: x => <b className="a-strong">{inr(x.net)}</b> },
    { key: 'method', label: 'Method', render: x => <MethodCell m={x.method} /> },
    { key: 'kyc', label: 'KYC name', render: x => <NameCheck ok={nameOk(x)} /> },
    {
      key: 'ts',
      label: 'Requested',
      serverSort: 'ts',
      render: x => (
        <span className="a-nowrap" title={dateTime(x.ts)}>
          {ago(x.ts)}
        </span>
      ),
    },
    { key: 'status', label: 'Status', render: x => <Status value={x.status} /> },
    {
      key: 'receipt',
      label: 'Host confirmation',
      render: x => (
        <span>
          <Receipt w={x} />
          {x.eta?.text ? <span className="a-small a-muted a-nowrap" style={{ display: 'block' }}>Told: {x.eta.text}</span> : null}
        </span>
      ),
    },
  ]

  const flags = w
    ? [
        missing(w) && `The host says this payment didn’t arrive${w.receipt.note ? `: “${w.receipt.note}”` : '.'}`,
        w.status === 'processing' && w.eta?.by && ms(w.eta.by) < now && `The promised time (${w.eta.text}) has passed.`,
        !nameOk(w) && `Account holder “${w.method.holder}” doesn’t match the host’s name “${host?.name ?? w.hostName}”.`,
        w.amount < economy.minWithdraw && `Below the ${inr(economy.minWithdraw)} minimum.`,
        w.amount > economy.maxWithdrawPerDay && `Above the ${inr(economy.maxWithdrawPerDay)} daily limit.`,
        host && host.status !== 'active' && `Host account is ${host.status}.`,
        balance && balance.onHold > 0 && `${inr(balance.onHold)} of this host’s earnings is on hold for review.`,
      ].filter(Boolean)
    : []

  const open = w && (w.status === 'requested' || w.status === 'processing' || missing(w))

  return (
    <div className="a-stack" style={{ gap: 20 }}>
      <PageHeader
        title="Withdrawals"
        subtitle="Host payout requests. Approve with a time, or reject and return the money. The host then confirms if it arrived."
        actions={
          <Button
            icon={Download}
            disabled={!rows.length}
            onClick={() =>
              exportCsv(`rebu-withdrawals-${tab}.csv`, rows, [
                { label: 'ID', value: x => x.id },
                { label: 'Host ID', value: x => x.hostId },
                { label: 'Host', value: x => x.hostName },
                { label: 'Amount (INR)', value: x => x.amount },
                { label: 'TDS (INR)', value: x => x.tds ?? 0 },
                { label: 'TDS (%)', value: x => x.tdsPct ?? 0 },
                { label: 'Transfer fee (INR)', value: x => x.transferFee ?? 0 },
                { label: 'Transfer fee (%)', value: x => x.transferFeePct ?? 0 },
                { label: 'Total Fee (INR)', value: x => x.fee },
                { label: 'Net payable (INR)', value: x => x.net },
                { label: 'Method', value: x => x.method.kind.toUpperCase() },
                { label: 'Account', value: x => x.method.label },
                { label: 'Holder', value: x => x.method.holder },
                { label: 'Name matches', value: x => (nameOk(x) ? 'yes' : 'no') },
                { label: 'Requested', value: x => new Date(x.ts).toISOString() },
                { label: 'Status', value: x => x.status },
                { label: 'Time given', value: x => x.eta?.text },
                { label: 'Host confirmation', value: x => x.receipt?.status },
                { label: 'Host note', value: x => x.receipt?.note },
                { label: 'UTR', value: x => x.utr },
                { label: 'Note', value: x => x.note },
                { label: 'Handled by', value: x => x.handledBy },
              ])
            }
          >
            Export CSV
          </Button>
        }
      />

      <Tabs
        value={view}
        onChange={setView}
        tabs={[
          { value: 'requests', label: 'Requests' },
          { value: 'rules', label: 'Rules & terms' },
        ]}
      />
      {view === 'rules' ? (
        <WithdrawalRules />
      ) : (
        <>
      <div className="a-grid c4">
        <Stat label="Waiting for approval" value={inr(tot('requested').amount)} sub={`${num(tot('requested').count)} requests`} icon={Hourglass} />
        <Stat label="Processing" value={inr(tot('processing').amount)} sub={`${num(tot('processing').count)} approved, not yet paid`} icon={Send} />
        <Stat label="Paid · last 7 days" value={inr(paid7.reduce((n, x) => n + x.net, 0))} sub={`${num(paid7.length)} payouts (net)`} icon={Banknote} />
        <Stat
          label="Avg. time to pay"
          value={avgPay == null ? '—' : hours(avgPay)}
          sub={avgPay == null ? 'Measured on payouts marked paid here' : `across ${num(timed.length)} payouts · target ${economy.payoutTime}`}
          icon={Clock}
        />
      </div>

      <div>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={STATUSES.map(s => ({
            value: s,
            label: (
              <>
                {label(s)} <span className="a-small a-muted">· {inr(tot(s).amount)}</span>
              </>
            ),
            count: tot(s).count,
          }))}
        />
        <Card padded={false}>
          <DataTable
            key={tab}
            rows={rows}
            columns={columns}
            {...serverTable(pg, res)}
            onRowClick={x => setOpenId(x.id)}
            selectable={tab === 'requested'}
            bulk={(ids, clear) => (
              <Button
                size="sm"
                variant="primary"
                icon={Check}
                disabled={busy}
                onClick={() => setBulk({ ids, clear })}
              >
                Approve
              </Button>
            )}
            empty={<Empty title={`No ${label(tab).toLowerCase()} withdrawals`} text={q || kind !== 'all' ? 'Nothing matches these filters.' : 'The queue is clear.'} />}
            toolbar={
              <>
                <SearchInput value={q} onChange={setQ} placeholder="ID, host, account, UTR" />
                <Select
                  value={kind}
                  onChange={e => setKind(e.target.value)}
                  options={[
                    { value: 'all', label: 'UPI & bank' },
                    { value: 'upi', label: 'UPI only' },
                    { value: 'bank', label: 'Bank only' },
                  ]}
                />
              </>
            }
          />
        </Card>
      </div>
        </>
      )}

      <Drawer
        open={!!w}
        title={w ? `Withdrawal ${w.id}` : ''}
        onClose={() => setOpenId(null)}
        footer={
          open ? (
            <>
              <Button variant="soft-danger" icon={X} disabled={busy} onClick={() => setModal('reject')}>
                {missing(w) ? 'Return money to host' : 'Reject'}
              </Button>
              {w.status === 'requested' ? (
                <Button variant="primary" icon={Check} disabled={busy} onClick={() => setModal('approve')}>
                  Approve
                </Button>
              ) : (
                <Button variant="primary" icon={CircleCheck} disabled={busy} onClick={() => setModal('paid')}>
                  {missing(w) ? 'Paid again' : 'Mark as paid'}
                </Button>
              )}
            </>
          ) : null
        }
      >
        {openId && !w ? <Loading /> : null}
        {w ? (
          <div className="a-stack" style={{ gap: 18 }}>
            <div className="a-row between">
              <div>
                <div className="a-stat-value">{inr(w.net)}</div>
                <div className="a-muted a-small">
                  {w.tds > 0 || w.transferFee > 0
                    ? `net payable · ${inr(w.amount)} − ${inr(w.tds || 0)} TDS − ${inr(w.transferFee || 0)} transfer fee`
                    : `net payable · ${inr(w.amount)} − ${inr(w.fee)} fee`}
                </div>
              </div>
              <Status value={w.status} />
            </div>

            <Who src={w.hostAvatar} name={w.hostName} sub={balance ? `${w.hostId} · balance ${inr(balance.available)}` : w.hostId} to={`/admin/hosts/${w.hostId}`} />

            {flags.length ? (
              <div className="a-card" style={{ padding: 12, background: 'var(--danger-soft)', borderColor: 'transparent', boxShadow: 'none' }}>
                {flags.map(f => (
                  <div key={f} className="a-row a-small" style={{ gap: 6, alignItems: 'flex-start' }}>
                    <TriangleAlert size={14} className="a-danger" style={{ marginTop: 2, flexShrink: 0 }} />
                    <span>{f}</span>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="a-timeline">
              <TimelineItem on title="Requested" sub={dateTime(w.ts)} />
              {w.status === 'rejected' ? (
                <TimelineItem on title="Rejected" sub={[w.rejectedAt && dateTime(w.rejectedAt), w.handledBy, w.note].filter(Boolean).join(' · ')} />
              ) : (
                <>
                  <TimelineItem
                    on={w.status !== 'requested'}
                    title="Approved"
                    sub={w.status === 'requested' ? 'Waiting for finance' : [w.approvedAt && dateTime(w.approvedAt), w.eta?.text && `host told ${w.eta.text}`].filter(Boolean).join(' · ') || w.handledBy}
                  />
                  <TimelineItem
                    on={w.status === 'paid'}
                    title="Paid"
                    sub={w.status === 'paid' ? [w.paidAt && dateTime(w.paidAt), w.utr].filter(Boolean).join(' · ') : `Expected within ${w.eta?.text || economy.payoutTime}`}
                  />
                  {w.eta?.text && w.status !== 'requested' ? (
                    <TimelineItem
                      on={!!w.receipt?.status}
                      title={w.receipt?.status === 'received' ? 'Host received it' : w.receipt?.status ? 'Host says not received' : 'Waiting for the host to confirm'}
                      sub={w.receipt?.at ? [dateTime(w.receipt.at), w.receipt.note].filter(Boolean).join(' · ') : null}
                    />
                  ) : null}
                </>
              )}
            </div>

            <dl className="a-dl">
              <dt>Amount</dt>
              <dd>{inr(w.amount)}</dd>
              {w.tds > 0 || w.transferFee > 0 || !w.fee ? (
                <>
                  <dt>TDS</dt>
                  <dd>
                    {inr(w.tds || 0)} <span className="a-muted">({pct(w.tdsPct ?? (w.amount ? ((w.tds || 0) / w.amount) * 100 : 0), 1)})</span>
                  </dd>
                  <dt>Transfer fee</dt>
                  <dd>
                    {inr(w.transferFee || 0)}{' '}
                    <span className="a-muted">({pct(w.transferFeePct ?? (w.amount ? ((w.transferFee || 0) / w.amount) * 100 : 0), 1)})</span>
                  </dd>
                </>
              ) : (
                <>
                  <dt>Fee (legacy)</dt>
                  <dd>
                    {inr(w.fee)} <span className="a-muted">({pct(w.amount ? (w.fee / w.amount) * 100 : 0, 1)})</span>
                  </dd>
                </>
              )}
              <dt>Net payable</dt>
              <dd>{inr(w.net)}</dd>
              <dt>Method</dt>
              <dd>
                {w.method.kind === 'upi' ? 'UPI' : 'Bank transfer'} · {w.method.label}
              </dd>
              <dt>Account holder</dt>
              <dd className="a-row" style={{ gap: 8 }}>
                {w.method.holder} <NameCheck ok={nameOk(w)} />
              </dd>
              {detail.data?.withdrawal ? (
                <>
                  <dt>Verified ID</dt>
                  <dd>{w.idType ? `${w.idType} ····${w.idLast4 || ''}` : <span className="a-muted">No ID on file</span>}</dd>
                </>
              ) : null}
              {w.method.kind === 'upi' ? null : (
                <>
                  <dt>Account</dt>
                  <dd className="a-mono">
                    {(account?.id === w.id && account.account) || w.method.account || '—'}
                    {w.method.ifsc ? ` · ${w.method.ifsc}` : ''}{' '}
                    {account?.id === w.id ? null : (
                      <Button size="sm" icon={Eye} onClick={reveal}>
                        Show full number
                      </Button>
                    )}
                  </dd>
                </>
              )}
              {w.utr ? (
                <>
                  <dt>UTR</dt>
                  <dd className="a-mono">{w.utr}</dd>
                </>
              ) : null}
              {w.note ? (
                <>
                  <dt>Note</dt>
                  <dd>{w.note}</dd>
                </>
              ) : null}
              {w.handledBy ? (
                <>
                  <dt>Handled by</dt>
                  <dd>{w.handledBy}</dd>
                </>
              ) : null}
            </dl>
          </div>
        ) : null}
      </Drawer>

      {modal === 'paid' && w ? (
        <PaidModal
          w={w}
          onClose={() => setModal(null)}
          onSave={utr => {
            setModal(null)
            markPaid(utr)
          }}
        />
      ) : null}
      {modal === 'approve' && w ? (
        <ApproveModal
          title="Approve withdrawal"
          message={`${inr(w.net)} to ${w.hostName}. When should the host expect the money?`}
          busy={busy}
          onClose={() => setModal(null)}
          onSave={eta => {
            setModal(null)
            approve(eta)
          }}
        />
      ) : null}
      {bulk ? (
        <ApproveModal
          title={`Approve ${bulk.ids.length} withdrawal${bulk.ids.length === 1 ? '' : 's'}`}
          message="Every selected host is told the same time."
          busy={busy}
          onClose={() => setBulk(null)}
          onSave={async eta => {
            const { ids, clear } = bulk
            setBulk(null)
            if (await approveMany(ids, eta)) clear()
          }}
        />
      ) : null}
      <Confirm
        open={modal === 'reject' && !!w}
        title={w && missing(w) ? 'Return the money?' : 'Reject withdrawal?'}
        message={
          w && missing(w)
            ? `Check with your bank that the transfer really failed first. ${inr(w.amount)} goes back to ${w.hostName}’s balance and can be withdrawn again.`
            : w && balance
            ? `${inr(w.amount)} goes back to ${w.hostName}’s available balance (${inr(balance.available)} → ${inr(balance.available + w.amount)}). The host sees the reason in the app.`
            : 'The host sees the reason in the app.'
        }
        confirmLabel="Reject & refund to balance"
        danger
        reason
        reasonLabel="Reason (shown to the host)"
        onClose={() => setModal(null)}
        onConfirm={reason => {
          setModal(null)
          reject(reason)
        }}
      />
    </div>
  )
}
