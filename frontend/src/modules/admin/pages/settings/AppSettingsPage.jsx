import { useState } from 'react'
import { AlertTriangle, Plus, RotateCcw, Save, X } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { errorText } from '../../api/client'
import { ago } from '../../utils/format'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Setting, Switch, Tabs, Textarea } from '../../components/ui'

const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k]]))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const VERSION = /^\d+\.\d+\.\d+$/
const cmpVersion = (a, b) => {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

// Each tab owns these top-level keys of config.settings.
const TABS = [
  { value: 'general', label: 'General', keys: ['maintenance', 'maintenanceMessage', 'minVersion', 'latestVersion', 'forceUpdate', 'support'] },
  { value: 'login', label: 'Login & OTP', keys: ['login', 'otp'] },
  { value: 'features', label: 'Features', keys: ['features'] },
  { value: 'hosts', label: 'Hosts', keys: ['hostApply', 'limits'] },
  { value: 'moderation', label: 'Moderation', keys: ['moderation'] },
]

const LOGIN_METHODS = [
  ['phone', 'Phone number + OTP', 'The default sign-in. Most users in India use this.'],
  ['google', 'Google', 'One-tap sign-in with a Google account.'],
  ['apple', 'Apple', 'Sign in with Apple. Required by the App Store when other social logins are offered on iOS.'],
  ['facebook', 'Facebook', 'Sign in with a Facebook account.'],
  ['email', 'Email', 'Email and password, mainly for users without a phone number.'],
]

const FEATURES = [
  ['festivalGifts', 'Festival gifts', 'The Festival tab in the gift panel (Diwali set). Switch it on for the festival season; while off, festival gifts are hidden and can’t be sent.'],
  ['randomCall', 'Random call', 'The “Random call” button that matches users with an available host.'],
  ['goLive', 'Go live', 'The Go Live option on the camera button. Hosts can’t start new live streams.'],
  ['premiumLive', 'Premium (ticketed) lives', 'Hosts can charge an entry ticket in coins for a live.'],
  ['rooms', 'Party & audio rooms', 'Multi-seat party rooms and audio rooms in Explore.'],
  ['moments', 'Moments', 'The Moments feed: posting, liking and commenting.'],
  ['gifts', 'Gifts', 'Sending gifts in calls, lives, rooms and chats.'],
  ['chat', 'Paid chat', 'Paid text messages to hosts. Chats become read-only when off.'],
  ['screenshotBlock', 'Screenshot & recording block', 'Blocks screenshots and screen recording on chats, calls and lives.'],
  ['hostApplications', 'Host applications', 'The “Become a host” entry. New people can’t apply while off.'],
  ['agencies', 'Agencies', 'Agency codes during host sign-up and agency earnings share.'],
]

/** Number field that keeps the draft numeric. */
function NumInput({ value, onChange, min = 0, max, affix, step = 1 }) {
  return (
    <Input
      type="number"
      min={min}
      max={max}
      step={step}
      affix={affix}
      value={value}
      onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      style={{ width: 160 }}
    />
  )
}

/** Add/remove a list of short strings. */
function ChipEditor({ values, onChange, placeholder, lower }) {
  const [text, setText] = useState('')
  const add = () => {
    const v = (lower ? text.toLowerCase() : text).trim()
    if (!v) return
    if (!values.some(x => x.toLowerCase() === v.toLowerCase())) onChange([...values, v])
    setText('')
  }
  return (
    <div className="a-stack" style={{ gap: 10 }}>
      <div className="a-row wrap" style={{ gap: 6 }}>
        {values.length === 0 ? <span className="a-small a-faint">None yet</span> : null}
        {values.map(v => (
          <span
            key={v}
            className="a-badge neutral"
            style={{ paddingRight: 4, gap: 4, display: 'inline-flex', alignItems: 'center' }}
          >
            {v}
            <button
              type="button"
              onClick={() => onChange(values.filter(x => x !== v))}
              aria-label={`Remove ${v}`}
              style={{ display: 'grid', placeItems: 'center', border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 2 }}
            >
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
      <div className="a-row">
        <Input
          value={text}
          placeholder={placeholder}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <Button icon={Plus} onClick={add} disabled={!text.trim()}>
          Add
        </Button>
      </div>
    </div>
  )
}

function SaveBar({ dirty, error, busy, meta, onDiscard, onSave }) {
  return (
    <div
      className="a-card a-row"
      style={{ position: 'sticky', bottom: 16, padding: '12px 16px', marginTop: 16, zIndex: 2, boxShadow: dirty ? 'var(--shadow-lg)' : undefined }}
    >
      <span className={`a-small ${error ? 'a-danger' : 'a-muted'}`}>{error ||
          (dirty
            ? 'You have unsaved changes'
            : `All changes saved${meta?.updatedAt ? ` · last updated ${ago(meta.updatedAt)}${meta.updatedBy ? ` by ${meta.updatedBy}` : ''}` : ''}`)}
      </span>
      <span className="a-spacer" />
      <Button variant="ghost" icon={RotateCcw} disabled={!dirty} onClick={onDiscard}>
        Discard
      </Button>
      <Button variant="primary" icon={Save} disabled={!dirty || !!error || busy} onClick={onSave}>
        {busy ? 'Saving…' : 'Save changes'}
      </Button>
    </div>
  )
}

function Warn({ tone = 'warning', children }) {
  return (
    <div
      className="a-row"
      style={{
        alignItems: 'flex-start',
        padding: '12px 14px',
        borderRadius: 'var(--radius-sm)',
        background: `var(--${tone}-soft)`,
        color: `var(--${tone})`,
        fontWeight: 600,
      }}
    >
      <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{children}</span>
    </div>
  )
}

/* ---------- Tabs ---------- */

function GeneralTab({ d, set }) {
  const ver = (key, os, v) => set({ [key]: { ...d[key], [os]: v } })
  return (
    <div className="a-stack">
      {d.maintenance ? (
        <Warn tone="danger">Maintenance mode is ON. Once saved, users and hosts see the message below and can’t use the app.</Warn>
      ) : null}
      <Card title="Maintenance">
        <Setting title="Maintenance mode" description="Shows a full-screen message in the app and blocks calls, lives and payments.">
          <Switch checked={d.maintenance} onChange={v => set({ maintenance: v })} />
        </Setting>
        <Field label="Message shown in the app" style={{ marginTop: 10 }}>
          <Textarea value={d.maintenanceMessage} maxLength={200} onChange={e => set({ maintenanceMessage: e.target.value })} />
        </Field>
      </Card>
      <Card title="App versions" subtitle="Versions below the minimum must update before they can sign in.">
        <div className="a-grid c2">
          {['android', 'ios'].map(os => (
            <div key={os} className="a-stack" style={{ gap: 12 }}>
              <b className="a-strong">{os === 'ios' ? 'iOS' : 'Android'}</b>
              <Field label="Minimum supported" error={!VERSION.test(d.minVersion[os]) ? 'Use the form 1.2.0' : null}>
                <Input className="a-mono" value={d.minVersion[os]} onChange={e => ver('minVersion', os, e.target.value.trim())} />
              </Field>
              <Field label="Latest" error={!VERSION.test(d.latestVersion[os]) ? 'Use the form 1.3.0' : null}>
                <Input className="a-mono" value={d.latestVersion[os]} onChange={e => ver('latestVersion', os, e.target.value.trim())} />
              </Field>
            </div>
          ))}
        </div>
        <div className="a-divider" />
        <Setting title="Force update" description="Users on any version older than the latest are asked to update and can’t skip.">
          <Switch checked={d.forceUpdate} onChange={v => set({ forceUpdate: v })} />
        </Setting>
      </Card>
      <Card title="Support contact" subtitle="Shown on Help & support in the app.">
        <div className="a-grid c2">
          <Field label="Support email">
            <Input type="email" value={d.support.email} onChange={e => set({ support: { ...d.support, email: e.target.value } })} />
          </Field>
          <Field label="Support hours">
            <Input value={d.support.hours} onChange={e => set({ support: { ...d.support, hours: e.target.value } })} />
          </Field>
        </div>
      </Card>
    </div>
  )
}

const generalError = d => {
  for (const os of ['android', 'ios']) {
    if (!VERSION.test(d.minVersion[os]) || !VERSION.test(d.latestVersion[os])) return 'Versions must look like 1.2.0'
    if (cmpVersion(d.minVersion[os], d.latestVersion[os]) > 0) return `${os === 'ios' ? 'iOS' : 'Android'}: minimum version is higher than latest`
  }
  if (d.maintenance && !d.maintenanceMessage.trim()) return 'Add a maintenance message'
  if (!/^\S+@\S+\.\S+$/.test(d.support.email)) return 'Enter a valid support email'
  return null
}

function LoginTab({ d, set }) {
  const on = Object.values(d.login).filter(Boolean).length
  const otp = patch => set({ otp: { ...d.otp, ...patch } })
  return (
    <div className="a-stack">
      <Card title="Login methods" subtitle="At least one method must stay on.">
        {LOGIN_METHODS.map(([key, title, desc]) => (
          <Setting key={key} title={title} description={desc}>
            <Switch
              checked={d.login[key]}
              disabled={d.login[key] && on === 1}
              onChange={v => set({ login: { ...d.login, [key]: v } })}
            />
          </Setting>
        ))}
      </Card>
      <Card title="OTP" subtitle="Used for phone sign-in and when changing a phone number.">
        <div className="a-grid c2">
          <Field label="SMS provider">
            <Select value={d.otp.provider} onChange={e => otp({ provider: e.target.value })} options={['MSG91', 'Twilio', 'Firebase']} />
          </Field>
          <Field label="Code length">
            <Select
              value={String(d.otp.length)}
              onChange={e => otp({ length: Number(e.target.value) })}
              options={[
                { value: '4', label: '4 digits' },
                { value: '6', label: '6 digits' },
              ]}
            />
          </Field>
          <Field label="Code expires after" hint="60 – 900 seconds">
            <NumInput value={d.otp.expirySecs} min={60} max={900} affix="sec" onChange={v => otp({ expirySecs: v })} />
          </Field>
          <Field label="Resend allowed after" hint="15 – 120 seconds">
            <NumInput value={d.otp.resendSecs} min={15} max={120} affix="sec" onChange={v => otp({ resendSecs: v })} />
          </Field>
        </div>
      </Card>
      <Card title="Test login" subtitle="For app store reviewers, QA and client testing. These numbers always accept the test OTP without sending an SMS.">
        <div className="a-stack">
          {d.otp.testNumber ? <Warn>Anyone with one of these numbers and the OTP can sign in. Clear them once testing is done.</Warn> : null}
          <div className="a-grid c2">
            <Field label="Test phone numbers" hint="10-digit mobiles, no +91. Up to 10, separated by commas. Leave empty to turn off" error={testNumberError(d.otp)}>
              <Input
                className="a-mono"
                maxLength={130}
                value={d.otp.testNumber || ''}
                onChange={e => otp({ testNumber: e.target.value.replace(/[^\d, ]/g, '') })}
                placeholder="9876543210, 9876543211"
              />
            </Field>
            <Field label="Test OTP" hint="4–8 digits" error={testOtpError(d.otp)}>
              <Input
                className="a-mono"
                inputMode="numeric"
                maxLength={8}
                value={d.otp.testOtp || ''}
                onChange={e => otp({ testOtp: e.target.value.replace(/\D/g, '') })}
              />
            </Field>
          </div>
        </div>
      </Card>
      <Card title="Default OTP for new sign-ups" subtitle="For client testing. New numbers can sign up with this code, no SMS. Accounts made this way keep using it. Existing accounts still get real SMS codes.">
        <div className="a-stack">
          {d.otp.fixedCode ? <Warn>Anyone can create an account with this code. Clear it before going live.</Warn> : null}
          <Field label="Default OTP" hint="4–8 digits. Leave empty to turn off" error={fixedCodeError(d.otp)}>
            <Input
              className="a-mono"
              inputMode="numeric"
              maxLength={8}
              value={d.otp.fixedCode || ''}
              onChange={e => otp({ fixedCode: e.target.value.replace(/\D/g, '') })}
              placeholder="123456"
            />
          </Field>
        </div>
      </Card>
    </div>
  )
}

const waError = v => (v && !/^\+?\d[\d\s-]{8,16}$/.test(v.trim()) ? 'A phone number with country code, e.g. +91 98765 43210' : null)
const fixedCodeError = o => (o.fixedCode && !/^\d{4,8}$/.test(o.fixedCode) ? '4–8 digits' : null)

// Mirrors the server: '' or up to 10 comma-separated 10-digit Indian mobiles (6–9 first), and '' or 4–8 digits.
const testNumberError = o =>
  o.testNumber && !/^[6-9]\d{9}(\s*,\s*[6-9]\d{9}){0,9}$/.test(o.testNumber.trim()) ? '10 digits each, starting 6–9, separated by commas' : null
const testOtpError = o => {
  if (o.testOtp && !/^\d{4,8}$/.test(o.testOtp)) return '4–8 digits'
  if (o.testNumber && !o.testOtp) return 'Set an OTP for the test numbers'
  return null
}

const loginError = d => {
  if (!Object.values(d.login).some(Boolean)) return 'Keep at least one login method on'
  if (testNumberError(d.otp) || testOtpError(d.otp)) return testNumberError(d.otp) || testOtpError(d.otp)
  const { expirySecs, resendSecs } = d.otp
  if (!(expirySecs >= 60 && expirySecs <= 900)) return 'OTP expiry must be 60–900 seconds'
  if (!(resendSecs >= 15 && resendSecs <= 120)) return 'Resend wait must be 15–120 seconds'
  if (resendSecs >= expirySecs) return 'Resend wait must be shorter than the expiry'
  return null
}

function FeaturesTab({ d, set }) {
  const off = FEATURES.filter(([k]) => !d.features[k]).length
  return (
    <Card title="Feature switches" subtitle="Turning a feature off hides it in the app within a minute. No app update needed." actions={off ? <Badge tone="warning">{off} off</Badge> : <Badge tone="success">All on</Badge>}>
      {FEATURES.map(([key, title, desc]) => (
        <Setting key={key} title={title} description={desc}>
          <Switch checked={d.features[key]} onChange={v => set({ features: { ...d.features, [key]: v } })} />
        </Setting>
      ))}
    </Card>
  )
}

function HostsTab({ d, set }) {
  const ha = patch => set({ hostApply: { ...d.hostApply, ...patch } })
  const lim = patch => set({ limits: { ...d.limits, ...patch } })
  return (
    <div className="a-stack">
      <Card title="Host applications">
        <Setting title="Minimum age" description="Applicants younger than this are rejected. Checked against the ID.">
          <NumInput value={d.hostApply.minAge} min={18} max={30} affix="yrs" onChange={v => ha({ minAge: v })} />
        </Setting>
        <Setting title="Women only" description="Only women can apply to host. Existing hosts keep hosting.">
          <Switch checked={d.hostApply.womenOnly !== false} onChange={v => ha({ womenOnly: v })} />
        </Setting>
        <Setting title="Live & rooms: women only" description="Only women can go live or create party and audio rooms. Men can still watch, join rooms and send gifts.">
          <Switch checked={d.hostApply.liveWomenOnly !== false} onChange={v => ha({ liveWomenOnly: v })} />
        </Setting>
        <Setting title="Require selfie" description="Applicants take a live selfie that is matched against their photos.">
          <Switch checked={d.hostApply.requireSelfie} onChange={v => ha({ requireSelfie: v })} />
        </Setting>
        <Setting title="Require government ID" description="Applicants upload one of the accepted IDs below.">
          <Switch checked={d.hostApply.requireId} onChange={v => ha({ requireId: v })} />
        </Setting>
        <Setting title="Auto-approve" description="Approve applications without a moderator review.">
          <Switch checked={d.hostApply.autoApprove} onChange={v => ha({ autoApprove: v })} />
        </Setting>
        {d.hostApply.autoApprove ? (
          <Warn tone="danger">Auto-approve skips the manual check for underage, fake and stolen-photo profiles. Only use it during testing.</Warn>
        ) : null}
        <Setting
          title="Approve profile edits"
          description="When a host changes her name, photos or bio, users keep seeing the old profile until an admin approves it (Host applications → Profile edits). Off: changes go live at once."
        >
          <Switch checked={d.hostApply.editApproval !== false} onChange={v => ha({ editApproval: v })} />
        </Setting>
        <div className="a-divider" />
        <Field label="Accepted ID types">
          <ChipEditor values={d.hostApply.idTypes} onChange={idTypes => ha({ idTypes })} placeholder="e.g. Voter ID" />
        </Field>
        <Field
          style={{ marginTop: 16 }}
          label="Host recruitment WhatsApp"
          hint="The official number from your Instagram ads. “Become a host” in the app shows a button to chat on WhatsApp. When she messages, send her a registration link from Host applications → Send registration link. Leave empty to hide the button."
          error={waError(d.hostApply.whatsapp)}
        >
          <Input className="a-mono" value={d.hostApply.whatsapp || ''} onChange={e => ha({ whatsapp: e.target.value.replace(/[^\d+\s-]/g, '') })} placeholder="+91 98765 43210" maxLength={20} />
        </Field>
      </Card>
      <Card title="Limits">
        <Setting title="Guests in a live" description="How many viewers a host can bring on screen at once.">
          <NumInput value={d.limits.maxGuestsInLive} min={0} max={8} onChange={v => lim({ maxGuestsInLive: v })} />
        </Setting>
        <Setting title="Seats in a party room" description="Including the host’s seat.">
          <NumInput value={d.limits.maxRoomSeats} min={2} max={16} onChange={v => lim({ maxRoomSeats: v })} />
        </Setting>
        <Setting title="Ring timeout" description="A call is marked missed if the host doesn’t answer in time.">
          <NumInput value={d.limits.ringTimeoutSecs} min={10} max={90} affix="sec" onChange={v => lim({ ringTimeoutSecs: v })} />
        </Setting>
        <Setting
          title="Callers at once"
          description="How many users a host can be on a call with at the same time. Each caller is billed separately at the host’s price."
        >
          <NumInput value={d.limits.maxCallsAtOnce ?? 1} min={1} max={4} affix="calls" onChange={v => lim({ maxCallsAtOnce: v })} />
        </Setting>
      </Card>
    </div>
  )
}

const hostsError = d => {
  const { minAge, requireId, idTypes } = d.hostApply
  if (!(minAge >= 18)) return 'Minimum age can’t be below 18'
  if (requireId && idTypes.length === 0) return 'Add at least one accepted ID type'
  if (waError(d.hostApply.whatsapp || '')) return 'Check the host recruitment WhatsApp number'
  const { maxGuestsInLive, maxRoomSeats, ringTimeoutSecs, maxCallsAtOnce } = d.limits
  if (!(maxGuestsInLive >= 0 && maxGuestsInLive <= 8)) return 'Live guests must be 0–8'
  if (!(maxRoomSeats >= 2 && maxRoomSeats <= 16)) return 'Room seats must be 2–16'
  if (!(ringTimeoutSecs >= 10 && ringTimeoutSecs <= 90)) return 'Ring timeout must be 10–90 seconds'
  if (!(Number.isInteger(maxCallsAtOnce) && maxCallsAtOnce >= 1 && maxCallsAtOnce <= 4)) return 'Callers at once must be 1–4'
  return null
}

function ModerationTab({ d, set }) {
  const m = patch => set({ moderation: { ...d.moderation, ...patch } })
  return (
    <div className="a-stack">
      <Card title="Auto-flag keywords" subtitle="Chats, bios, moments and live titles containing these words are flagged for review.">
        <ChipEditor values={d.moderation.autoFlagKeywords} lower onChange={autoFlagKeywords => m({ autoFlagKeywords })} placeholder="Add a word or phrase" />
      </Card>
      <Card title="Rules">
        <Setting title="Block contact sharing" description="Hides phone numbers, UPI IDs and social handles in chats and replaces them with ••••.">
          <Switch checked={d.moderation.blockContactSharing} onChange={v => m({ blockContactSharing: v })} />
        </Setting>
        <Setting title="Auto-suspend after reports" description="Suspends an account pending review once it gets this many open reports. 0 turns it off.">
          <NumInput value={d.moderation.maxReportsBeforeAutoSuspend} min={0} max={100} onChange={v => m({ maxReportsBeforeAutoSuspend: v })} />
        </Setting>
        <Setting title="Keep live recordings for review" description="Stores live streams for 7 days so reports can be checked.">
          <Switch checked={d.moderation.liveRecordingForReview} onChange={v => m({ liveRecordingForReview: v })} />
        </Setting>
      </Card>
    </div>
  )
}

const moderationError = d => {
  const n = d.moderation.maxReportsBeforeAutoSuspend
  return n === '' || n < 0 ? 'Enter a report count (0 to turn off)' : null
}

const PANELS = {
  general: [GeneralTab, generalError],
  login: [LoginTab, loginError],
  features: [FeaturesTab, () => null],
  hosts: [HostsTab, hostsError],
  moderation: [ModerationTab, moderationError],
}

function Editor({ tab, settings, meta, onSave }) {
  const keys = TABS.find(t => t.value === tab).keys
  const saved = pick(settings, keys)
  const [draft, setDraft] = useState(saved)
  const [Panel, validate] = PANELS[tab]
  const dirty = !same(draft, saved)
  const error = dirty ? validate(draft) : null
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    await onSave(draft)
    setBusy(false)
  }
  return (
    <>
      <Panel d={draft} set={patch => setDraft(x => ({ ...x, ...patch }))} />
      <SaveBar dirty={dirty} error={error} busy={busy} meta={meta} onDiscard={() => setDraft(saved)} onSave={save} />
    </>
  )
}

function ResetModal({ open, onClose, onReset }) {
  const [text, setText] = useState('')
  return (
    <Modal
      open={open}
      title="Reset mock data?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={text !== 'RESET'} onClick={onReset}>
            Reset everything
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <p className="a-muted">
          Restores the client-side demo data that pages without a backend still use. Server data and settings aren’t touched.
        </p>
        <Field label={<>Type <span className="a-mono">RESET</span> to confirm</>}>
          <Input className="a-mono" value={text} onChange={e => setText(e.target.value)} autoFocus />
        </Field>
      </div>
    </Modal>
  )
}

export default function AppSettingsPage() {
  const { db, me, setConfig, configMeta, reset } = useStore()
  const toast = useToast()
  const [tab, setTab] = useState('general')
  const [resetting, setResetting] = useState(false)
  const settings = db.config.settings
  const superAdmin = me?.role === 'super_admin'

  const tabs = [...TABS, ...(superAdmin ? [{ value: 'danger', label: 'Danger zone' }] : [])]

  const save = async draft => {
    const name = TABS.find(t => t.value === tab).label
    try {
      await setConfig('settings', s => ({ ...s, ...draft }))
      toast(`${name} settings saved`)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <>
      <PageHeader title="App settings" subtitle="Controls for the REBU app. Saved changes reach every user’s app within a minute." />
      {settings.maintenance ? (
        <div style={{ marginBottom: 16 }}>
          <Warn tone="danger">The app is in maintenance mode. Users can’t use REBU until you turn it off in General.</Warn>
        </div>
      ) : null}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'danger' && superAdmin ? (
        <Card title="Danger zone" subtitle="Only super admins see this." style={{ borderColor: 'var(--danger)' }}>
          <Setting title="Reset mock data" description="Restores the client-side demo data still used where the backend has no endpoint yet. Server data isn’t affected.">
            <Button variant="soft-danger" icon={RotateCcw} onClick={() => setResetting(true)}>
              Reset mock data
            </Button>
          </Setting>
        </Card>
      ) : tab !== 'danger' ? (
        <Editor key={tab} tab={tab} settings={settings} meta={configMeta.settings} onSave={save} />
      ) : null}

      {resetting ? (
        <ResetModal
          open
          onClose={() => setResetting(false)}
          onReset={() => {
            reset()
            setResetting(false)
            setTab('general')
            toast('Mock data reset')
          }}
        />
      ) : null}
    </>
  )
}
