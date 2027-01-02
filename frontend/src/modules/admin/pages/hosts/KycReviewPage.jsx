import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowRight, BadgeCheck, Check, Eye, History, Pencil, X, XCircle } from 'lucide-react'
import { useToast } from '../../hooks/useToast'
import { useApi } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import { Avatar, Badge, Button, Card, Field, Input, Modal, PageHeader, Pending, Status, Textarea } from '../../components/ui'
import { ago, dateTime, inr } from '../../utils/format'

const REJECT_REASONS = [
  'Aadhaar photo is blurry or cut off',
  'Name on the Aadhaar card doesn’t match the bank account',
  'The back of the Aadhaar card is missing',
  'Bank account details don’t match the passbook',
  'Someone else’s bank account',
]

const CHECKLIST = [
  ['front', 'Front of the Aadhaar card is readable'],
  ['back', 'Back of the Aadhaar card is readable'],
  ['name', 'Name on the Aadhaar card matches the bank account holder'],
  ['number', 'Account number and IFSC match the passbook or cheque'],
]

function Photo({ src, label }) {
  if (!src) {
    return (
      <figure style={{ margin: 0 }}>
        <div className="a-thumb a-muted a-small" style={{ width: '100%', aspectRatio: '16 / 10', display: 'grid', placeItems: 'center' }}>
          Not provided
        </div>
        <figcaption className="a-small a-muted" style={{ marginTop: 6, fontWeight: 600 }}>
          {label}
        </figcaption>
      </figure>
    )
  }
  return (
    <figure style={{ margin: 0 }}>
      <a href={src} target="_blank" rel="noreferrer" title="Open full size">
        <img src={src} alt={label} className="a-thumb" loading="lazy" style={{ width: '100%', aspectRatio: '16 / 10', display: 'block', objectFit: 'cover' }} />
      </a>
      <figcaption className="a-small a-muted" style={{ marginTop: 6, fontWeight: 600 }}>
        {label}
      </figcaption>
    </figure>
  )
}

function Row({ label, children }) {
  return (
    <div className="a-row" style={{ justifyContent: 'space-between', gap: 16, padding: '8px 0' }}>
      <span className="a-muted a-small" style={{ fontWeight: 600 }}>
        {label}
      </span>
      <span style={{ textAlign: 'right' }}>{children}</span>
    </div>
  )
}

function RejectModal({ open, name, onClose, onSave, busy }) {
  const [picked, setPicked] = useState('')
  const [custom, setCustom] = useState('')
  const reason = custom.trim() || picked
  return (
    <Modal
      open={open}
      title={`Send ${name}’s details back?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={!reason || busy} onClick={() => onSave(reason)}>
            Send back
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <p className="a-muted">She sees this in the app and can send corrected details. She can’t withdraw until they’re verified.</p>
        <div className="a-stack" style={{ gap: 10 }}>
          {REJECT_REASONS.map(r => (
            <label key={r} className="a-row" style={{ cursor: 'pointer', fontWeight: 600 }}>
              <input type="radio" name="kyc-reason" className="a-check" checked={picked === r} onChange={() => setPicked(r)} />
              {r}
            </label>
          ))}
        </div>
        <Field label="Or write your own" hint="She reads this, so keep it short and polite.">
          <Textarea value={custom} onChange={e => setCustom(e.target.value)} placeholder="e.g. Please send a photo of your passbook too" />
        </Field>
      </div>
    </Modal>
  )
}

function BankModal({ open, kyc, onClose, onSave, busy }) {
  const [f, setF] = useState({ holder: kyc.bank?.holder || '', account: '', ifsc: kyc.bank?.ifsc || '', bankName: kyc.bank?.bankName || '', upi: kyc.upi || '', note: '' })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const valid = f.holder.trim().length > 1 && /^\d{9,18}$/.test(f.account) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(f.ifsc.toUpperCase()) && (!f.upi || /^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(f.upi))
  return (
    <Modal
      open={open}
      title="Change the payout account"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid || busy} onClick={() => onSave({ ...f, ifsc: f.ifsc.toUpperCase() })}>
            Save account
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <p className="a-muted">
          This is the only way the account changes — the host can’t edit it in the app. She gets a notification. Type the full account number from the document she sent.
        </p>
        <Field label="Account holder">
          <Input value={f.holder} onChange={e => set('holder', e.target.value)} placeholder="Name as on the bank account" />
        </Field>
        <Field label="Account number">
          <Input value={f.account} onChange={e => set('account', e.target.value.replace(/\D/g, ''))} placeholder="9–18 digits" inputMode="numeric" />
        </Field>
        <Field label="IFSC code">
          <Input value={f.ifsc} onChange={e => set('ifsc', e.target.value.toUpperCase())} placeholder="HDFC0001234" />
        </Field>
        <Field label="Bank name (optional)">
          <Input value={f.bankName} onChange={e => set('bankName', e.target.value)} placeholder="HDFC Bank" />
        </Field>
        <Field label="UPI ID (optional)" hint="Leave empty to remove the saved UPI ID.">
          <Input value={f.upi} onChange={e => set('upi', e.target.value)} placeholder="name@bank" />
        </Field>
        <Field label="Why it changed" hint="Kept in her KYC history and the audit log.">
          <Input value={f.note} onChange={e => set('note', e.target.value)} placeholder="e.g. She called support from her registered number" />
        </Field>
      </div>
    </Modal>
  )
}

function Review({ d, reload }) {
  const toast = useToast()
  const [checks, setChecks] = useState({})
  const [rejecting, setRejecting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [full, setFull] = useState(null)
  const [busy, setBusy] = useState(false)

  const k = d.kyc
  const hostId = k.host?.id
  const name = k.host?.name || 'this host'
  const verified = k.status === 'verified'
  const allChecked = CHECKLIST.every(([c]) => checks[c])
  const nameMatch = k.aadhaar?.name && k.bank?.holder && k.aadhaar.name.trim().toLowerCase() === k.bank.holder.trim().toLowerCase()
  const profileMatch = k.aadhaar?.name && d.kyc.profileName && k.aadhaar.name.trim().toLowerCase() === d.kyc.profileName.trim().toLowerCase()

  const act = async (fn, ok) => {
    setBusy(true)
    try {
      await fn()
      toast(ok)
      setRejecting(false)
      setEditing(false)
      setFull(null)
      reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
    setBusy(false)
  }

  const reveal = async () => {
    try {
      setFull(await api.post(`/admin/kyc/${hostId}/reveal`))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Host KYC', to: '/admin/host-kyc' }, { label: name }]}
        title={
          <span className="a-row" style={{ gap: 14 }}>
            <Avatar src={k.host?.avatar} name={name} size={52} />
            <span>
              {name}
              <span className="a-row wrap" style={{ gap: 8, marginTop: 4, fontSize: 13, fontWeight: 600 }}>
                <Status value={k.status} />
                {k.submittedAt ? (
                  <span className="a-muted" title={dateTime(k.submittedAt)}>
                    Sent {ago(k.submittedAt)}
                  </span>
                ) : null}
                {k.phone ? <span className="a-mono a-muted">{k.phone}</span> : null}
              </span>
            </span>
          </span>
        }
        actions={
          <>
            <Link to={`/admin/hosts/${hostId}`} className="a-btn secondary">
              Host profile <ArrowRight size={16} />
            </Link>
            {verified ? (
              <Button variant="primary" icon={Pencil} onClick={() => setEditing(true)}>
                Change account
              </Button>
            ) : (
              <>
                <Button variant="soft-danger" icon={X} disabled={busy || k.status === 'none'} onClick={() => setRejecting(true)}>
                  Send back
                </Button>
                <Button
                  variant="success"
                  icon={Check}
                  disabled={!allChecked || busy || k.status === 'none'}
                  title={allChecked ? undefined : 'Work through the checklist first'}
                  onClick={() => act(() => api.post(`/admin/kyc/${hostId}/verify`), `${name}’s KYC is verified`)}
                >
                  Verify
                </Button>
              </>
            )}
          </>
        }
      />

      {verified ? (
        <div className="a-card" style={{ padding: 16, marginBottom: 16, boxShadow: 'none', borderColor: 'transparent', background: 'var(--success-soft)' }}>
          <div className="a-row wrap">
            <BadgeCheck size={22} className="a-success" />
            <div style={{ flex: 1, minWidth: 220 }}>
              <b className="a-success">Verified</b>
              <span className="a-muted">
                {' '}
                by {k.reviewedBy || 'Unknown'}
                {k.reviewedAt ? ` · ${dateTime(k.reviewedAt)}` : ''}
              </span>
              <div className="a-small a-muted" style={{ marginTop: 6 }}>
                She is paid into this account only, and can’t change it in the app. Use <b className="a-strong">Change account</b> if she asks support to move it.
              </div>
            </div>
          </div>
        </div>
      ) : k.status === 'rejected' ? (
        <div className="a-card" style={{ padding: 16, marginBottom: 16, boxShadow: 'none', borderColor: 'transparent', background: 'var(--danger-soft)' }}>
          <div className="a-row wrap">
            <XCircle size={22} className="a-danger" />
            <div style={{ flex: 1, minWidth: 220 }}>
              <b className="a-danger">Sent back</b>
              <span className="a-muted"> {k.reason}</span>
              <div className="a-small a-muted" style={{ marginTop: 6 }}>She can send corrected details from the app. She can’t withdraw until then.</div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="a-grid c2">
        <Card title="Aadhaar card">
          <div className="a-grid c2" style={{ marginBottom: 12 }}>
            <Photo src={k.photos?.front} label="Front" />
            <Photo src={k.photos?.back} label="Back" />
          </div>
          <Row label="Name on the card">
            <b className="a-strong">{k.aadhaar?.name || '—'}</b>
          </Row>
          <Row label="Aadhaar number">
            <span className="a-mono">{full?.aadhaar || k.aadhaar?.number || '—'}</span>
          </Row>
          <Row label="Name on REBU">
            <span>
              {d.kyc.profileName || '—'} {k.aadhaar?.name ? <Badge tone={profileMatch ? 'success' : 'warning'}>{profileMatch ? 'Same' : 'Different'}</Badge> : null}
            </span>
          </Row>
          <div style={{ marginTop: 12 }}>
            <Button icon={Eye} onClick={reveal} disabled={!!full}>
              {full ? 'Full details shown' : 'Show full numbers'}
            </Button>
            <div className="a-small a-muted" style={{ marginTop: 6 }}>Every look is written to the audit log.</div>
          </div>
        </Card>

        <Card title="Payout account">
          <Row label="Account holder">
            <b className="a-strong">{k.bank?.holder || '—'}</b>
          </Row>
          <Row label="Account number">
            <span className="a-mono">{full?.account || k.bank?.account || '—'}</span>
          </Row>
          <Row label="IFSC">
            <span className="a-mono">{k.bank?.ifsc || '—'}</span>
          </Row>
          <Row label="Bank">
            <span>{[k.bank?.bankName, k.bank?.branch].filter(Boolean).join(' · ') || '—'}</span>
          </Row>
          <Row label="UPI ID">
            <span className="a-mono">{k.upi || '—'}</span>
          </Row>
          {k.photos?.passbook ? (
            <div style={{ marginTop: 12 }}>
              <Photo src={k.photos.passbook} label="Passbook / cancelled cheque" />
            </div>
          ) : null}
          {!nameMatch && k.bank?.holder && k.aadhaar?.name ? (
            <div className="a-row" style={{ marginTop: 12, gap: 8 }}>
              <AlertTriangle size={18} className="a-warning" />
              <span className="a-small a-warning a-strong">The bank account is in a different name from the Aadhaar card.</span>
            </div>
          ) : null}
        </Card>
      </div>

      {verified || k.status === 'none' ? null : (
        <Card title="Before you verify" subtitle="Each one is your confirmation that you looked. Payouts go to this account.">
          <div className="a-stack" style={{ gap: 10 }}>
            {CHECKLIST.map(([c, label]) => (
              <label key={c} className="a-row" style={{ cursor: 'pointer', fontWeight: 600 }}>
                <input type="checkbox" className="a-check" checked={!!checks[c]} onChange={() => setChecks(x => ({ ...x, [c]: !x[c] }))} />
                {label}
              </label>
            ))}
          </div>
        </Card>
      )}

      <div className="a-grid c2">
        <Card title="Recent withdrawals">
          {d.withdrawals?.length ? (
            d.withdrawals.map(w => (
              <Row key={w.id} label={`${dateTime(w.createdAt)}`}>
                <span>
                  {inr(w.amount)} <Status value={w.status} />
                </span>
              </Row>
            ))
          ) : (
            <p className="a-muted a-small">She hasn’t withdrawn anything yet.</p>
          )}
        </Card>

        <Card title="History" actions={<History size={16} className="a-muted" />}>
          {k.history?.length ? (
            k.history
              .slice()
              .reverse()
              .map((h, i) => (
                <div key={i} style={{ padding: '8px 0' }}>
                  <b className="a-strong">{h.action}</b>
                  <span className="a-muted"> · {h.by}</span>
                  <div className="a-small a-muted">
                    {dateTime(h.at)}
                    {h.note ? ` — ${h.note}` : ''}
                  </div>
                </div>
              ))
          ) : (
            <p className="a-muted a-small">Nothing yet.</p>
          )}
        </Card>
      </div>

      <RejectModal
        open={rejecting}
        name={name}
        busy={busy}
        onClose={() => setRejecting(false)}
        onSave={reason => act(() => api.post(`/admin/kyc/${hostId}/reject`, { reason }), `Sent back to ${name}`)}
      />
      {editing ? (
        <BankModal
          open
          kyc={k}
          busy={busy}
          onClose={() => setEditing(false)}
          onSave={body => act(() => api.patch(`/admin/kyc/${hostId}/bank`, body), 'Payout account updated')}
        />
      ) : null}
    </>
  )
}

export default function KycReviewPage() {
  const { id } = useParams()
  const res = useApi(`/admin/kyc/${id}`)
  return <Pending res={res} title="Couldn’t load this KYC">{d => <Review d={d} reload={res.reload} />}</Pending>
}
