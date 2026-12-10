import { useState } from 'react'
import { Ban, Copy, MessageCircle } from 'lucide-react'
import { useToast } from '../../hooks/useToast'
import { serverTable, useApi, usePaging } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import { Badge, Button, Card, Confirm, DataTable, Empty, Field, Input, Modal, Seg, Select, Textarea } from '../../components/ui'
import { ago, date } from '../../utils/format'

// Registration links: the team sends one to a woman who messaged the
// recruitment WhatsApp; she fills in the form at rebu.live/join/<code> and the
// application appears under Pending for review.

const linkUrl = token => `${window.location.origin}/join/${token}`

const whatsappMessage = (invite, url) =>
  `Hi${invite.name ? ` ${invite.name}` : ''}! 👋 Thank you for your interest in becoming a REBU host.\n\nPlease fill in your registration form here:\n${url}\n\nThe link is only for you and works until ${date(invite.expiresAt)}. After you send the form, our team will check your details and reply here.`

const waHref = (invite, url) => `https://wa.me/91${invite.phone}?text=${encodeURIComponent(whatsappMessage(invite, url))}`

const STATE = {
  open: { tone: 'info', label: 'Waiting for her' },
  used: { tone: 'success', label: 'Form received' },
  expired: { tone: 'neutral', label: 'Expired' },
  revoked: { tone: 'neutral', label: 'Cancelled' },
}

async function copy(text, toast, ok) {
  try {
    await navigator.clipboard.writeText(text)
    toast(ok)
  } catch {
    toast('Couldn’t copy. Select the link and copy it by hand.', 'error')
  }
}

/** Create a link, then show it with Copy / Send on WhatsApp. */
export function InviteModal({ open, agencies, onClose, onCreated }) {
  const toast = useToast()
  const [f, setF] = useState({ phone: '', name: '', agencyId: '', days: '7', note: '' })
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState(null)
  const set = patch => setF(x => ({ ...x, ...patch }))
  const errors = { phone: !/^[6-9]\d{9}$/.test(f.phone) ? 'Her 10-digit WhatsApp number, no +91' : null }
  const valid = !errors.phone

  const create = async () => {
    setTouched(true)
    if (!valid) return
    setBusy(true)
    try {
      const { invite } = await api.post('/admin/host-invites', { phone: f.phone, name: f.name.trim(), agencyId: f.agencyId || null, days: Number(f.days), note: f.note.trim() })
      setMade(invite)
      onCreated?.()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const url = made ? linkUrl(made.token) : ''
  return (
    <Modal
      open={open}
      title={made ? 'Link ready: send it on WhatsApp' : 'Send a registration link'}
      onClose={onClose}
      footer={
        made ? (
          <>
            <Button icon={Copy} onClick={() => copy(whatsappMessage(made, url), toast, 'Message with link copied')}>
              Copy message
            </Button>
            <Button variant="primary" icon={MessageCircle} onClick={() => window.open(waHref(made, url), '_blank', 'noopener')}>
              Send on WhatsApp
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={create} disabled={busy || (touched && !valid)}>
              {busy ? 'Creating…' : 'Create link'}
            </Button>
          </>
        )
      }
    >
      {made ? (
        <div className="a-stack">
          <p className="a-small a-muted" style={{ margin: 0 }}>
            <b>Send on WhatsApp</b> opens a chat with {made.name || 'her'} (+91 {made.phone}) with the message ready, so you only press send. Or copy the link below.
          </p>
          <div className="a-row" style={{ gap: 8 }}>
            <Input className="a-mono" readOnly value={url} onFocus={e => e.target.select()} />
            <Button icon={Copy} onClick={() => copy(url, toast, 'Link copied')}>
              Copy link
            </Button>
          </div>
          <p className="a-small a-muted" style={{ margin: 0 }}>
            Works once, until {date(made.expiresAt)}. Her REBU login will be +91 {made.phone}. When she sends the form it appears under <b>Pending</b>: check it and approve.
          </p>
        </div>
      ) : (
        <div className="a-stack">
          <p className="a-small a-muted" style={{ margin: 0 }}>
            For a woman who messaged the recruitment WhatsApp. Enter the number she messaged from: that becomes her REBU login, so she doesn’t need an OTP to fill in the form.
          </p>
          <div className="a-grid c2">
            <Field label="Her WhatsApp number" error={touched ? errors.phone : null}>
              <Input className="a-mono" inputMode="numeric" maxLength={10} value={f.phone} onChange={e => set({ phone: e.target.value.replace(/\D/g, '') })} placeholder="9876543210" autoFocus />
            </Field>
            <Field label="Her name (optional)">
              <Input value={f.name} maxLength={40} onChange={e => set({ name: e.target.value })} />
            </Field>
            <Field label="Agency" hint="Pick one if an agency referred her. She can’t change it.">
              <Select value={f.agencyId} onChange={e => set({ agencyId: e.target.value })} options={[{ value: '', label: 'No agency / she can type a code' }, ...agencies.filter(a => a.status === 'active').map(a => ({ value: a.id, label: `${a.name} (${a.code})` }))]} />
            </Field>
            <Field label="Link works for">
              <Select value={f.days} onChange={e => set({ days: e.target.value })} options={[{ value: '1', label: '1 day' }, { value: '3', label: '3 days' }, { value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '30', label: '30 days' }]} />
            </Field>
          </div>
          <Field label="Internal note (optional)" hint="Only admins see this, e.g. which ad she came from.">
            <Textarea rows={2} maxLength={300} value={f.note} onChange={e => set({ note: e.target.value })} />
          </Field>
        </div>
      )}
    </Modal>
  )
}

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Waiting' },
  { value: 'used', label: 'Received' },
  { value: 'expired', label: 'Expired' },
  { value: 'revoked', label: 'Cancelled' },
]

/** Every link sent, with its state. */
export function LinksTable({ reloadKey, onOpenApplication }) {
  const toast = useToast()
  const [status, setStatus] = useState('all')
  const [cancel, setCancel] = useState(null)
  const pg = usePaging({ status: status === 'all' ? undefined : status, k: reloadKey }, 20)
  const res = useApi('/admin/host-invites', pg.query)

  const columns = [
    {
      key: 'who',
      label: 'Candidate',
      render: i => (
        <div>
          <b className="a-strong">{i.name || 'No name'}</b>
          <span className="a-small a-muted a-mono" style={{ display: 'block' }}>
            +91 {i.phone}
          </span>
        </div>
      ),
    },
    { key: 'agency', label: 'Agency', render: i => (i.agency ? `${i.agency.name}` : <span className="a-faint">—</span>) },
    { key: 'status', label: 'Status', render: i => <Badge tone={STATE[i.status]?.tone}>{STATE[i.status]?.label || i.status}</Badge> },
    {
      key: 'sent',
      label: 'Created',
      render: i => (
        <span className="a-small">
          {ago(i.createdAt)} · {i.createdBy}
          <span className="a-muted" style={{ display: 'block' }}>
            {i.status === 'open' ? `expires ${date(i.expiresAt)}` : i.usedAt ? `sent ${ago(i.usedAt)}` : ''}
          </span>
        </span>
      ),
    },
    { key: 'note', label: 'Note', render: i => <span className="a-small a-muted">{i.note || ''}</span> },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: i => (
        <span className="a-row" style={{ gap: 6, justifyContent: 'flex-end' }} onClick={e => e.stopPropagation()}>
          {i.status === 'open' ? (
            <>
              <Button size="sm" icon={MessageCircle} onClick={() => window.open(waHref(i, linkUrl(i.token)), '_blank', 'noopener')}>
                Resend
              </Button>
              <Button size="sm" variant="ghost" iconOnly icon={Copy} title="Copy link" aria-label="Copy link" onClick={() => copy(linkUrl(i.token), toast, 'Link copied')} />
              <Button size="sm" variant="ghost" iconOnly icon={Ban} title="Cancel link" aria-label="Cancel link" onClick={() => setCancel(i)} />
            </>
          ) : i.applicationId ? (
            <Button size="sm" onClick={() => onOpenApplication(i.applicationId)}>
              Open form{i.applicationStatus && i.applicationStatus !== 'pending' ? ` (${i.applicationStatus})` : ''}
            </Button>
          ) : null}
        </span>
      ),
    },
  ]

  return (
    <>
      <Card padded={false}>
        <DataTable
          rows={res.data?.items}
          columns={columns}
          {...serverTable(pg, res)}
          toolbar={<Seg options={FILTERS} value={status} onChange={setStatus} />}
          empty={<Empty icon={MessageCircle} title="No links yet" text="Use “Send registration link” for each woman who messages the recruitment WhatsApp." />}
        />
      </Card>
      <Confirm
        open={!!cancel}
        title={`Cancel the link for ${cancel?.name || `+91 ${cancel?.phone}`}?`}
        message="The link stops working straight away. You can send her a new one later."
        confirmLabel="Cancel link"
        danger
        onClose={() => setCancel(null)}
        onConfirm={async () => {
          try {
            await api.post(`/admin/host-invites/${cancel.id}/revoke`)
            toast('Link cancelled')
            setCancel(null)
            res.reload()
          } catch (e) {
            toast(errorText(e), 'error')
          }
        }}
      />
    </>
  )
}
