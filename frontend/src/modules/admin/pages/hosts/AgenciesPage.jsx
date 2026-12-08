import { useEffect, useMemo, useState } from 'react'
import { Building2, Download, IndianRupee, Pencil, Plus, RotateCcw, ShieldOff, Trash2, Users } from 'lucide-react'
import { useToast } from '../../hooks/useToast'
import { useStore } from '../../hooks/useStore'
import { serverTable, useApi, usePaging } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import {
  Badge,
  Button,
  Card,
  Confirm,
  DataTable,
  Drawer,
  Empty,
  ErrorState,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  SearchInput,
  Seg,
  Stat,
  Status,
  Who,
} from '../../components/ui'
import { date, exportCsv, inr, num } from '../../utils/format'

const STATUS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
]

const PERIODS = [
  { value: 'month', label: 'This month' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
]
const periodLabel = p => PERIODS.find(x => x.value === p)?.label || 'This month'

const r2 = n => Math.round(n * 100) / 100

/** Worked example of the split for a ₹100 video call, for the agency form. */
function SplitExample({ commissionPct, cut, companyPct }) {
  const gross = 100
  const commission = r2((gross * commissionPct) / 100)
  const share = gross - commission
  const fromHost = r2((share * (cut || 0)) / 100)
  const fromCompany = Math.min(commission, r2((gross * (companyPct || 0)) / 100))
  return (
    <div className="a-small" style={{ background: 'var(--a-surface-2, rgba(127,127,127,.08))', borderRadius: 10, padding: '10px 12px', lineHeight: 1.6 }}>
      <b>Example: a user pays {inr(gross)} for a video call</b>
      <div>
        Company commission {commissionPct}% = {inr(commission)} → the company pays the agency {inr(fromCompany)} and keeps {inr(r2(commission - fromCompany))}
      </div>
      <div>
        Host share {inr(share)} → the agency takes {inr(fromHost)} and the host gets {inr(r2(share - fromHost))}
      </div>
      <div>
        <b>
          Host {inr(r2(share - fromHost))} · Agency {inr(r2(fromHost + fromCompany))} · Company {inr(r2(commission - fromCompany))}
        </b>
      </div>
    </div>
  )
}

/** Host / agency / company split for a period (from the server's `money`). */
function MoneyRows({ m }) {
  if (!m) return null
  return (
    <dl className="a-dl" style={{ gridTemplateColumns: '1fr auto' }}>
      <dt>Users paid these hosts</dt>
      <dd>{inr(m.gross)}</dd>
      <dt>Host earnings (after all cuts)</dt>
      <dd>
        <b className="a-strong">{inr(m.hostNet)}</b>
      </dd>
      <dt>Agency commission from hosts’ share</dt>
      <dd>{inr(m.agencyFromHosts)}</dd>
      <dt>Agency commission paid by the company</dt>
      <dd>{inr(m.agencyFromCompany)}</dd>
      <dt>Agency commission, total</dt>
      <dd>
        <b className="a-strong">{inr(m.agencyTotal)}</b>
      </dd>
      <dt>Company commission (after paying the agency)</dt>
      <dd>
        <b className="a-strong">{inr(m.companyNet)}</b>
      </dd>
    </dl>
  )
}

const prefixOf = name =>
  (String(name).toUpperCase().replace(/[^A-Z]/g, '') + 'XXXX').slice(0, 4)

const randomDigits = () => String(1000 + Math.floor(Math.random() * 9000))

function useDebounced(value, delay = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}

function AgencyForm({ open, agency, digits, codes, busy, onClose, onSave }) {
  const [f, setF] = useState(() => ({
    name: agency?.name || '',
    code: agency?.code || '',
    owner: agency?.owner || '',
    phone: agency?.phone || '',
    email: agency?.email || '',
    city: agency?.city || '',
    cut: String(agency?.cut ?? 10),
    companyPct: String(agency?.companyPct ?? 0),
  }))
  const { db } = useStore()
  const commissionPct = db.config.economy?.commission?.video ?? 40
  // New agencies get a code that follows the name until the admin edits it.
  const [autoCode, setAutoCode] = useState(!agency)
  const [touched, setTouched] = useState(false)
  const set = (k, v) => setF(s => ({ ...s, [k]: v }))

  const code = (autoCode ? (f.name.trim() ? prefixOf(f.name) + digits : '') : f.code).toUpperCase().trim()
  const cut = Number(f.cut)
  const companyPct = Number(f.companyPct)
  const errors = {
    name: !f.name.trim() ? 'Required' : null,
    code: !code
      ? 'Required'
      : !/^[A-Z0-9]{4,12}$/.test(code)
        ? '4–12 letters or digits'
        : codes.includes(code)
          ? 'Another agency already uses this code'
          : null,
    owner: !f.owner.trim() ? 'Required' : null,
    phone: !f.phone.trim() ? 'Required' : !/^[+\d][\d\s-]{7,}$/.test(f.phone.trim()) ? 'Enter a valid phone number' : null,
    email: f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim()) ? 'Enter a valid email' : null,
    city: !f.city.trim() ? 'Required' : null,
    cut: f.cut === '' || !Number.isFinite(cut) || cut < 0 || cut > 50 ? 'Between 0 and 50' : null,
    companyPct: f.companyPct === '' || !Number.isFinite(companyPct) || companyPct < 0 || companyPct > 30 ? 'Between 0 and 30' : null,
  }
  const valid = Object.values(errors).every(e => !e)
  const err = k => (touched ? errors[k] : null)

  const submit = () => {
    setTouched(true)
    if (!valid) return
    onSave({
      name: f.name.trim(),
      code,
      owner: f.owner.trim(),
      phone: f.phone.trim(),
      email: f.email.trim(),
      city: f.city.trim(),
      cut: Math.round(cut * 10) / 10,
      companyPct: Math.round(companyPct * 10) / 10,
    })
  }

  return (
    <Modal
      open={open}
      title={agency ? `Edit ${agency.name}` : 'New agency'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy || (touched && !valid)}>
            {agency ? 'Save changes' : 'Create agency'}
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <Field label="Agency name" error={err('name')}>
          <Input value={f.name} onChange={e => set('name', e.target.value)} autoFocus placeholder="e.g. Star Talent" />
        </Field>
        <Field
          label="Agency code"
          error={code && errors.code ? errors.code : err('code')}
          hint={autoCode ? 'Generated from the name. Hosts enter this when they apply.' : 'Hosts enter this when they apply.'}
        >
          <Input
            className="a-mono"
            value={code}
            onChange={e => {
              setAutoCode(false)
              set('code', e.target.value.toUpperCase().replace(/\s/g, ''))
            }}
            maxLength={12}
          />
        </Field>
        <div className="a-grid c2">
          <Field label="Owner" error={err('owner')}>
            <Input value={f.owner} onChange={e => set('owner', e.target.value)} />
          </Field>
          <Field label="Phone" error={err('phone')}>
            <Input value={f.phone} onChange={e => set('phone', e.target.value)} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Email" error={err('email')}>
            <Input type="email" value={f.email} onChange={e => set('email', e.target.value)} />
          </Field>
          <Field label="City" error={err('city')}>
            <Input value={f.city} onChange={e => set('city', e.target.value)} />
          </Field>
        </div>
        <div className="a-grid c2">
          <Field label="Agency cut from host earnings" error={err('cut') || (f.cut !== '' && errors.cut)} hint="% of each host’s share (after company commission) that goes to the agency. 0–50%.">
            <Input type="number" min="0" max="50" step="0.5" affix="%" value={f.cut} onChange={e => set('cut', e.target.value)} />
          </Field>
          <Field label="Commission paid by the company" error={err('companyPct') || (f.companyPct !== '' && errors.companyPct)} hint="% of what users pay that the company gives the agency from its own commission. The host’s pay doesn’t change. 0–30%.">
            <Input type="number" min="0" max="30" step="0.5" affix="%" value={f.companyPct} onChange={e => set('companyPct', e.target.value)} />
          </Field>
        </div>
        <SplitExample commissionPct={commissionPct} cut={Number.isFinite(cut) ? cut : 0} companyPct={Number.isFinite(companyPct) ? companyPct : 0} />
      </div>
    </Modal>
  )
}

export default function AgenciesPage() {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const [period, setPeriod] = useState('month')
  const [form, setForm] = useState(null) // { agency|null, digits }
  const [confirm, setConfirm] = useState(null) // agency
  const [deleting, setDeleting] = useState(null) // agency
  const [openId, setOpenId] = useState(null)
  const [busy, setBusy] = useState(false)
  const term = useDebounced(q.trim())

  const pg = usePaging({ q: term || undefined, status: status === 'all' ? undefined : status, period }, 20)
  const res = useApi('/admin/agencies', pg.query)
  const rows = res.data?.items

  // Every agency (there are few) for the header totals and code uniqueness.
  const allRes = useApi('/admin/agencies', { limit: 100, period })
  const all = useMemo(() => allRes.data?.items || [], [allRes.data])
  const detail = useApi(openId ? `/admin/agencies/${openId}` : null, openId ? { period } : undefined)

  const totals = useMemo(
    () => ({
      count: allRes.data?.total ?? all.length,
      active: all.filter(a => a.status === 'active').length,
      hosts: all.reduce((n, a) => n + (a.hosts || 0), 0),
      agency: all.reduce((n, a) => n + (a.money?.agencyTotal || 0), 0),
      company: all.reduce((n, a) => n + (a.money?.companyNet || 0), 0),
      hostNet: all.reduce((n, a) => n + (a.money?.hostNet || 0), 0),
    }),
    [all, allRes.data],
  )

  const open = openId ? detail.data?.agency || (rows || []).find(a => a.id === openId) || null : null
  const openHosts = detail.data?.hosts || []

  const reloadAll = () => {
    res.reload()
    allRes.reload()
    if (openId) detail.reload()
  }

  const run = async (fn, ok) => {
    setBusy(true)
    try {
      await fn()
      toast(ok)
      reloadAll()
      setBusy(false)
      return true
    } catch (e) {
      toast(errorText(e), 'error')
      setBusy(false)
      return false
    }
  }

  const save = async data => {
    const ok = form.agency
      ? await run(() => api.patch(`/admin/agencies/${form.agency.id}`, data), 'Agency saved')
      : await run(() => api.post('/admin/agencies', data), `${data.name} created`)
    if (ok) setForm(null)
  }

  const setAgencyStatus = (a, next, reason) =>
    run(() => api.post(`/admin/agencies/${a.id}/status`, { status: next, reason: reason || undefined }), `${a.name} ${next === 'active' ? 'activated' : 'suspended'}`)

  const columns = [
    {
      key: 'name',
      label: 'Agency',
      serverSort: 'name',
      render: a => (
        <div>
          <b className="a-strong">{a.name}</b>
          <span className="a-small a-muted a-mono" style={{ display: 'block' }}>
            {a.code}
          </span>
        </div>
      ),
    },
    {
      key: 'owner',
      label: 'Owner',
      render: a => (
        <div>
          <span style={{ fontWeight: 600 }}>{a.owner || '—'}</span>
          <span className="a-small a-muted a-nowrap" style={{ display: 'block' }}>
            {a.phone}
            {a.email ? ` · ${a.email}` : ''}
          </span>
        </div>
      ),
    },
    { key: 'city', label: 'City', render: a => a.city || '—' },
    { key: 'hosts', label: 'Hosts', align: 'right', render: a => num(a.hosts) },
    { key: 'cut', label: 'Cut from host', align: 'right', serverSort: 'cut', render: a => `${a.cut}%` },
    { key: 'companyPct', label: 'Paid by company', align: 'right', serverSort: 'companyPct', render: a => `${a.companyPct || 0}%` },
    { key: 'hostNet', label: 'Host earnings', align: 'right', render: a => inr(a.money?.hostNet || 0) },
    { key: 'agencyTotal', label: 'Agency commission', align: 'right', render: a => <b className="a-strong">{inr(a.money?.agencyTotal || 0)}</b> },
    { key: 'companyNet', label: 'Company commission', align: 'right', render: a => inr(a.money?.companyNet || 0) },
    { key: 'status', label: 'Status', render: a => <Status value={a.status} /> },
    { key: 'created', label: 'Created', serverSort: 'created', render: a => <span className="a-nowrap">{date(a.created)}</span> },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: a => (
        <span className="a-row" style={{ gap: 4, justifyContent: 'flex-end' }} onClick={e => e.stopPropagation()}>
          <Button size="sm" variant="ghost" iconOnly icon={Pencil} aria-label="Edit" title="Edit" onClick={() => setForm({ agency: a })} />
          {a.status === 'active' ? (
            <Button size="sm" variant="ghost" iconOnly icon={ShieldOff} aria-label="Suspend" title="Suspend" onClick={() => setConfirm(a)} />
          ) : (
            <Button size="sm" variant="ghost" iconOnly icon={RotateCcw} aria-label="Activate" title="Activate" onClick={() => setConfirm(a)} />
          )}
        </span>
      ),
    },
  ]

  const codesExcept = id => all.filter(a => a.id !== id).map(a => a.code.toUpperCase())

  return (
    <>
      <PageHeader
        title="Agencies"
        subtitle="Agencies bring in hosts. Each agency has its own commission: a cut of its hosts’ earnings and a commission paid by the company."
        actions={
          <>
            <Button
              icon={Download}
              onClick={() =>
                exportCsv('rebu-agencies.csv', all, [
                  { label: 'ID', value: a => a.id },
                  { label: 'Name', value: a => a.name },
                  { label: 'Code', value: a => a.code },
                  { label: 'Owner', value: a => a.owner },
                  { label: 'Phone', value: a => a.phone },
                  { label: 'Email', value: a => a.email },
                  { label: 'City', value: a => a.city },
                  { label: 'Hosts', value: a => a.hosts },
                  { label: 'Cut from host (%)', value: a => a.cut },
                  { label: 'Paid by company (%)', value: a => a.companyPct || 0 },
                  { label: `Users paid (INR, ${periodLabel(period)})`, value: a => a.money?.gross || 0 },
                  { label: 'Host earnings (INR)', value: a => a.money?.hostNet || 0 },
                  { label: 'Agency from hosts (INR)', value: a => a.money?.agencyFromHosts || 0 },
                  { label: 'Agency from company (INR)', value: a => a.money?.agencyFromCompany || 0 },
                  { label: 'Agency total (INR)', value: a => a.money?.agencyTotal || 0 },
                  { label: 'Company commission (INR)', value: a => a.money?.companyNet || 0 },
                  { label: 'Status', value: a => a.status },
                  { label: 'Created', value: a => date(a.created) },
                ])
              }
            >
              Export CSV
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => setForm({ agency: null, digits: randomDigits() })}>
              New agency
            </Button>
          </>
        }
      />

      <div className="a-row between" style={{ marginBottom: 12 }}>
        <span className="a-small a-muted">Money figures below are for: <b>{periodLabel(period)}</b> (user-paid earnings; REBU bonuses aren’t shared).</span>
        <Seg options={PERIODS} value={period} onChange={setPeriod} />
      </div>
      <div className="a-grid c4" style={{ marginBottom: 20 }}>
        <Stat label="Agencies" value={num(totals.count)} icon={Building2} sub={`${totals.active} active · ${num(totals.hosts)} hosts`} />
        <Stat label="Host earnings" value={inr(totals.hostNet)} icon={Users} sub="hosts in agencies, after cuts" />
        <Stat label="Agency commission" value={inr(totals.agency)} icon={IndianRupee} sub="from hosts + paid by company" />
        <Stat label="Company commission" value={inr(totals.company)} icon={IndianRupee} sub="after paying agencies" />
      </div>

      <Card padded={false}>
        <DataTable
          rows={rows}
          columns={columns}
          {...serverTable(pg, res)}
          onRowClick={a => setOpenId(a.id)}
          toolbar={
            <>
              <SearchInput value={q} onChange={setQ} placeholder="Name, code, owner, city" />
              <Seg options={STATUS} value={status} onChange={setStatus} />
            </>
          }
          empty={
            totals.count ? (
              <Empty title="No results" text="Try a different search or filter." />
            ) : (
              <Empty icon={Building2} title="No agencies yet" text="Create one to give hosts an agency code." />
            )
          }
        />
      </Card>

      <Drawer
        open={!!open}
        title={open?.name}
        onClose={() => setOpenId(null)}
        footer={
          open ? (
            <>
              <Button icon={Pencil} onClick={() => setForm({ agency: open })}>
                Edit
              </Button>
              {open.status === 'active' ? (
                <Button variant="soft-danger" icon={ShieldOff} onClick={() => setConfirm(open)}>
                  Suspend
                </Button>
              ) : (
                <Button variant="primary" icon={RotateCcw} onClick={() => setConfirm(open)}>
                  Activate
                </Button>
              )}
              {!open.hosts ? (
                <Button variant="ghost" icon={Trash2} onClick={() => setDeleting(open)}>
                  Delete
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {open ? (
          <div className="a-stack">
            <dl className="a-dl" style={{ gridTemplateColumns: '120px 1fr' }}>
              <dt>Code</dt>
              <dd className="a-mono">{open.code}</dd>
              <dt>Status</dt>
              <dd>
                <Status value={open.status} />
              </dd>
              <dt>Owner</dt>
              <dd>{open.owner || '—'}</dd>
              <dt>Phone</dt>
              <dd>{open.phone || '—'}</dd>
              <dt>Email</dt>
              <dd>{open.email || '—'}</dd>
              <dt>City</dt>
              <dd>{open.city || '—'}</dd>
              <dt>Cut from host</dt>
              <dd>{open.cut}% of the host’s share</dd>
              <dt>Paid by company</dt>
              <dd>{open.companyPct || 0}% of what users pay</dd>
              <dt>Created</dt>
              <dd>{date(open.created)}</dd>
            </dl>
            <div className="a-divider" style={{ margin: 0 }} />
            <div className="a-row between">
              <b className="a-strong">Money · {periodLabel(period)}</b>
              <Seg options={PERIODS} value={period} onChange={setPeriod} />
            </div>
            <MoneyRows m={open.money} />
            <div className="a-divider" style={{ margin: 0 }} />
            <div className="a-row between">
              <b className="a-strong">Hosts</b>
              <Badge>{openHosts.length}</Badge>
            </div>
            {detail.error ? (
              <ErrorState error={detail.error} onRetry={detail.reload} />
            ) : !detail.data ? (
              <Loading />
            ) : openHosts.length ? (
              <div className="a-stack" style={{ gap: 12 }}>
                {openHosts.map(h => (
                  <div key={h.id} className="a-stack" style={{ gap: 4 }}>
                    <div className="a-row between">
                      <Who src={h.avatar} name={h.name} sub={`Lv ${h.level} · lifetime ${inr(h.lifetime || 0)}`} to={`/admin/hosts/${h.id}`} />
                      <Status value={h.status === 'active' ? (h.online ? 'online' : 'offline') : h.status} />
                    </div>
                    <span className="a-small a-muted">
                      {periodLabel(period)}: host {inr(h.money?.hostNet || 0)} · agency {inr(h.money?.agencyTotal || 0)} · company {inr(h.money?.companyNet || 0)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <Empty icon={Users} title="No hosts yet" text={`Hosts join by entering code ${open.code} when they apply.`} />
            )}
          </div>
        ) : null}
      </Drawer>

      {form ? (
        <AgencyForm
          open
          agency={form.agency}
          digits={form.digits || '0000'}
          codes={codesExcept(form.agency?.id)}
          busy={busy}
          onClose={() => setForm(null)}
          onSave={save}
        />
      ) : null}

      <Confirm
        open={!!confirm && confirm.status === 'active'}
        title={`Suspend ${confirm?.name}?`}
        message="New applicants can’t use this agency’s code. Existing hosts stay with the agency, but while it’s suspended the agency earns no commission: hosts keep their full share and the company pays nothing extra."
        confirmLabel="Suspend agency"
        danger
        reason
        onClose={() => setConfirm(null)}
        onConfirm={async reason => {
          if (await setAgencyStatus(confirm, 'suspended', reason)) setConfirm(null)
        }}
      />
      <Confirm
        open={!!confirm && confirm.status !== 'active'}
        title={`Activate ${confirm?.name}?`}
        message="The agency code works again for new applicants and the agency earns commission again from now on."
        confirmLabel="Activate"
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (await setAgencyStatus(confirm, 'active')) setConfirm(null)
        }}
      />
      <Confirm
        open={!!deleting}
        title={`Delete ${deleting?.name}?`}
        message="The agency and its code are removed for good. Only agencies with no hosts can be deleted."
        confirmLabel="Delete agency"
        danger
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          const a = deleting
          if (await run(() => api.del(`/admin/agencies/${a.id}`), `${a.name} deleted`)) {
            setDeleting(null)
            setOpenId(null)
          }
        }}
      />
    </>
  )
}
