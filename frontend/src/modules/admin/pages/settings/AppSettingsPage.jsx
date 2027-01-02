// App settings — the user app and the platform.
//
// Host rules live on their own page (Settings → Host app settings, page
// permission `host_settings`). What stays here is everything that belongs to
// the viewer's side of the app, plus the settings that are app-wide because
// REBU ships one binary and one sign-in: maintenance, versions, login, OTP and
// moderation. Each tab saves only its own fields, scoped on the server
// (backend/src/modules/config/settingsScope.js).
import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { canAccess } from '../../routes/nav'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Setting, Switch, Tabs, Textarea } from '../../components/ui'
import ScopedEditor from './app/ScopedEditor'
import { SupportTab } from './app/SupportTab'
import { ChipEditor, NumInput, Warn } from './app/shared'
import { VERSION, cmpVersion, supportError } from './app/helpers'

// Each tab owns these paths of config.settings. A path not listed on either
// settings page fails the server's startup check, so nothing goes missing.
const TABS = [
  {
    value: 'platform',
    label: 'Platform',
    paths: ['maintenance', 'maintenanceMessage', 'minVersion', 'latestVersion', 'forceUpdate'],
  },
  { value: 'login', label: 'Login & OTP', paths: ['login', 'otp'] },
  {
    value: 'features',
    label: 'User features',
    paths: ['features.festivalGifts', 'features.randomCall', 'features.gifts', 'features.chat', 'features.moments', 'limits.freeMessagesPerDay'],
  },
  { value: 'moderation', label: 'Safety & moderation', paths: ['moderation', 'features.screenshotBlock'] },
  {
    value: 'support',
    label: 'Help & support',
    paths: ['support.email', 'support.whatsapp', 'support.hours', 'support.note', 'support.topics', 'support.faqs'],
    audience: 'user',
  },
]

const LOGIN_METHODS = [
  ['phone', 'Phone number + OTP', 'The only sign-in the app has, so it stays on.'],
]

// Everything a viewer sees. Host-side switches are on the Host app settings page.
const USER_FEATURES = [
  ['festivalGifts', 'Festival gifts', 'The Festival tab in the gift panel (Diwali set). Switch it on for the festival season; while off, festival gifts are hidden and can’t be sent.'],
  ['randomCall', 'Random call', 'The “Random call” button that matches users with an available host.'],
  ['gifts', 'Gifts', 'Sending gifts in calls, lives, rooms and chats.'],
  ['chat', 'Paid chat', 'Paid text messages to hosts. Chats become read-only when off.'],
  ['moments', 'Moments', 'The Moments feed: posting, liking and commenting.'],
]

/* ---------- Platform ---------- */

function PlatformTab({ d, set }) {
  const ver = (key, os, v) => set({ [key]: { ...d[key], [os]: v } })
  return (
    <div className="a-stack">
      <Warn tone="warning">
        These settings reach users and hosts alike — REBU is one app and one sign-in, so they can’t be set separately per side.
      </Warn>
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
    </div>
  )
}

const platformError = d => {
  for (const os of ['android', 'ios']) {
    if (!VERSION.test(d.minVersion[os]) || !VERSION.test(d.latestVersion[os])) return 'Versions must look like 1.2.0'
    if (cmpVersion(d.minVersion[os], d.latestVersion[os]) > 0) return `${os === 'ios' ? 'iOS' : 'Android'}: minimum version is higher than latest`
  }
  if (d.maintenance && !d.maintenanceMessage.trim()) return 'Add a maintenance message'
  return null
}

/* ---------- Login & OTP ---------- */

function LoginTab({ d, set }) {
  const otp = patch => set({ otp: { ...d.otp, ...patch } })
  return (
    <div className="a-stack">
      <Warn tone="warning">Sign-in is shared: hosts use the same login and the same OTP rules.</Warn>
      <Card title="Login methods" subtitle="Google, Apple, Facebook and email sign-in aren’t built in the app yet.">
        {LOGIN_METHODS.map(([key, title, desc]) => (
          <Setting key={key} title={title} description={desc}>
            <Switch
              checked={d.login[key]}
              disabled={d.login[key]}
              onChange={v => set({ login: { ...d.login, [key]: v } })}
            />
          </Setting>
        ))}
      </Card>
      <Card title="OTP" subtitle="Used for phone sign-in and when changing a phone number.">
        <div className="a-grid c2">
          <Field label="SMS provider" hint="The gateway name recorded on every code sent">
            <Input value={d.otp.provider || ''} maxLength={40} onChange={e => otp({ provider: e.target.value })} />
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
  if (!d.login.phone) return 'Phone sign-in must stay on'
  if (!String(d.otp.provider || '').trim()) return 'Name the SMS provider'
  if (testNumberError(d.otp) || testOtpError(d.otp)) return testNumberError(d.otp) || testOtpError(d.otp)
  if (fixedCodeError(d.otp)) return fixedCodeError(d.otp)
  const { expirySecs, resendSecs } = d.otp
  if (!(expirySecs >= 60 && expirySecs <= 900)) return 'OTP expiry must be 60–900 seconds'
  if (!(resendSecs >= 15 && resendSecs <= 120)) return 'Resend wait must be 15–120 seconds'
  if (resendSecs >= expirySecs) return 'Resend wait must be shorter than the expiry'
  return null
}

/* ---------- User features ---------- */

function UserFeaturesTab({ d, set }) {
  const off = USER_FEATURES.filter(([k]) => !d.features[k]).length
  const lim = patch => set({ limits: { ...d.limits, ...patch } })
  return (
    <div className="a-stack">
      <Card
        title="User features"
        subtitle="What a viewer can do in the app. Turning one off hides it within a minute — no app update needed. Going live, rooms and agencies are on Host app settings."
        actions={off ? <Badge tone="warning">{off} off</Badge> : <Badge tone="success">All on</Badge>}
      >
        {USER_FEATURES.map(([key, title, desc]) => (
          <Setting key={key} title={title} description={desc}>
            <Switch checked={d.features[key]} onChange={v => set({ features: { ...d.features, [key]: v } })} />
          </Setting>
        ))}
      </Card>
      <Card title="Chat allowance">
        <Setting title="Free messages a day" description="Messages a user may send to hosts each day before coins are charged. 0 charges every message.">
          <NumInput value={d.limits.freeMessagesPerDay ?? 0} min={0} max={100} affix="msgs" onChange={v => lim({ freeMessagesPerDay: v })} />
        </Setting>
      </Card>
    </div>
  )
}

const userFeaturesError = d => {
  const n = d.limits?.freeMessagesPerDay
  return n === '' || n < 0 ? 'Enter a number of free messages (0 to charge for every message)' : null
}

/* ---------- Safety & moderation ---------- */

function ModerationTab({ d, set }) {
  const m = patch => set({ moderation: { ...d.moderation, ...patch } })
  return (
    <div className="a-stack">
      <Warn tone="warning">Moderation applies to users and hosts alike.</Warn>
      <Card title="Auto-flag keywords" subtitle="Chats, bios, moments and live titles containing these words are flagged for review.">
        <ChipEditor values={d.moderation.autoFlagKeywords} lower onChange={autoFlagKeywords => m({ autoFlagKeywords })} placeholder="Add a word or phrase" />
      </Card>
      <Card title="Rules">
        <Setting title="Block contact sharing" description="Messages with phone numbers or email addresses aren’t sent.">
          <Switch checked={d.moderation.blockContactSharing} onChange={v => m({ blockContactSharing: v })} />
        </Setting>
        <Setting title="Auto-suspend after reports" description="Suspends an account pending review once it gets this many open reports. 0 turns it off.">
          <NumInput value={d.moderation.maxReportsBeforeAutoSuspend} min={0} max={100} onChange={v => m({ maxReportsBeforeAutoSuspend: v })} />
        </Setting>
        <Setting title="Keep live recordings for review" description="Lives are recorded so moderators can check a report after the stream has ended.">
          <Switch checked={d.moderation.liveRecordingForReview} onChange={v => m({ liveRecordingForReview: v })} />
        </Setting>
        <Setting title="Screenshot & recording block" description="Blocks screenshots and screen recording on the chat screens (Android), for whoever is on them.">
          <Switch checked={d.features.screenshotBlock} onChange={v => set({ features: { ...d.features, screenshotBlock: v } })} />
        </Setting>
      </Card>
    </div>
  )
}

const moderationError = d => {
  const n = d.moderation.maxReportsBeforeAutoSuspend
  return n === '' || n < 0 ? 'Enter a report count (0 to turn off)' : null
}

/* ---------- Danger zone ---------- */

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

const PANELS = {
  platform: [PlatformTab, platformError],
  login: [LoginTab, loginError],
  features: [UserFeaturesTab, userFeaturesError],
  moderation: [ModerationTab, moderationError],
  support: [SupportTab, supportError],
}

export default function AppSettingsPage() {
  const { db, me, configMeta, reset } = useStore()
  const toast = useToast()
  const [tab, setTab] = useState('platform')
  const [resetting, setResetting] = useState(false)
  const settings = db.config.settings
  const superAdmin = me?.role === 'super_admin'

  const tabs = [...TABS, ...(superAdmin ? [{ value: 'danger', label: 'Danger zone' }] : [])]
  const current = TABS.find(t => t.value === tab)
  const [Panel, validate] = PANELS[tab] || []

  return (
    <>
      <PageHeader
        title="App settings"
        subtitle="The user app, and the controls that cover the whole of REBU. Saved changes reach every app within a minute."
        actions={
          canAccess(me, 'host_settings') ? (
            <Link className="a-btn ghost" to="/admin/settings/host">
              Host app settings
            </Link>
          ) : null
        }
      />
      {settings.maintenance ? (
        <div style={{ marginBottom: 16 }}>
          <Warn tone="danger">The app is in maintenance mode. Users can’t use REBU until you turn it off under Platform.</Warn>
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
      ) : current ? (
        <ScopedEditor
          key={tab}
          paths={current.paths}
          audience={current.audience}
          settings={settings}
          meta={configMeta.settings}
          Panel={Panel}
          validate={validate}
          extra={{ audience: 'user', contact: true }}
        />
      ) : null}

      {resetting ? (
        <ResetModal
          open
          onClose={() => setResetting(false)}
          onReset={() => {
            reset()
            setResetting(false)
            setTab('platform')
            toast('Mock data reset')
          }}
        />
      ) : null}
    </>
  )
}
