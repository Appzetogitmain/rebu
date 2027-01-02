// Host app settings — everything that belongs to the host side of REBU.
//
// Deliberately holds nothing app-wide: maintenance, app versions, login, OTP
// and moderation cover users too, so they stay on App settings and a role with
// only `host_settings` cannot reach them. The server enforces that split on
// every save (backend/src/modules/config/settingsScope.js), not just this page.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../../hooks/useStore'
import { canAccess } from '../../routes/nav'
import { Badge, Card, Field, Input, PageHeader, Setting, Switch, Tabs } from '../../components/ui'
import ScopedEditor from './app/ScopedEditor'
import { SupportTab } from './app/SupportTab'
import { ChipEditor, NumInput, Warn } from './app/shared'
import { supportError, waError } from './app/helpers'

const TABS = [
  { value: 'apply', label: 'Host applications', paths: ['hostApply'] },
  {
    value: 'features',
    label: 'Host features',
    paths: ['features.goLive', 'features.premiumLive', 'features.rooms', 'features.hostApplications', 'features.agencies'],
  },
  {
    value: 'limits',
    label: 'Live & call limits',
    paths: ['limits.maxGuestsInLive', 'limits.maxRoomSeats', 'limits.ringTimeoutSecs', 'limits.maxCallsAtOnce'],
  },
  { value: 'support', label: 'Help & support', paths: ['support.topics', 'support.faqs'], audience: 'host' },
]

// What a host can do. Viewer-side switches are on App settings → User features.
const HOST_FEATURES = [
  ['goLive', 'Go live', 'The Go Live option on the camera button. Hosts can’t start new live streams while off.'],
  ['premiumLive', 'Premium (ticketed) lives', 'Hosts can charge an entry ticket in coins for a live.'],
  ['rooms', 'Party & audio rooms', 'Hosts can open multi-seat party rooms and audio rooms. Users can still join rooms that are open.'],
  ['hostApplications', 'Host applications', 'The “Become a host” entry. New people can’t apply while off.'],
  ['agencies', 'Agencies', 'Joining an agency with a code, at host sign-up and later. Hosts already in an agency keep it, and its share.'],
]

/* ---------- Host applications ---------- */

function HostApplyTab({ d, set }) {
  const ha = patch => set({ hostApply: { ...d.hostApply, ...patch } })
  return (
    <div className="a-stack">
      <Card title="Who may host">
        <Setting title="Minimum age" description="Applicants younger than this are rejected. Checked against the ID.">
          <NumInput value={d.hostApply.minAge} min={18} max={30} affix="yrs" onChange={v => ha({ minAge: v })} />
        </Setting>
        <Setting title="Women only" description="Off: anyone can apply to host — female, male or not defined. On: only women can apply. Existing hosts keep hosting either way.">
          <Switch checked={d.hostApply.womenOnly === true} onChange={v => ha({ womenOnly: v })} />
        </Setting>
        <Setting title="Live & rooms: women only" description="Only women can go live or create party and audio rooms. Men can still watch, join rooms and send gifts.">
          <Switch checked={d.hostApply.liveWomenOnly !== false} onChange={v => ha({ liveWomenOnly: v })} />
        </Setting>
      </Card>
      <Card title="Verification">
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
      </Card>
      <Card title="Recruitment">
        <Field
          label="Host recruitment WhatsApp"
          hint="The official number from your Instagram ads. “Become a host” in the app shows a button to chat on WhatsApp. When she messages, send her a registration link from Host applications → Send registration link. Leave empty to hide the button."
          error={waError(d.hostApply.whatsapp)}
        >
          <Input className="a-mono" value={d.hostApply.whatsapp || ''} onChange={e => ha({ whatsapp: e.target.value.replace(/[^\d+\s-]/g, '') })} placeholder="+91 98765 43210" maxLength={20} />
        </Field>
      </Card>
    </div>
  )
}

const hostApplyError = d => {
  const { minAge, requireId, idTypes } = d.hostApply
  if (!(minAge >= 18)) return 'Minimum age can’t be below 18'
  if (requireId && idTypes.length === 0) return 'Add at least one accepted ID type'
  if (waError(d.hostApply.whatsapp || '')) return 'Check the host recruitment WhatsApp number'
  return null
}

/* ---------- Host features ---------- */

function HostFeaturesTab({ d, set }) {
  const off = HOST_FEATURES.filter(([k]) => !d.features[k]).length
  return (
    <Card
      title="Host features"
      subtitle="What hosts can do. Turning one off hides it in the app within a minute — no app update needed. Gifts, paid chat and Moments are on App settings → User features."
      actions={off ? <Badge tone="warning">{off} off</Badge> : <Badge tone="success">All on</Badge>}
    >
      {HOST_FEATURES.map(([key, title, desc]) => (
        <Setting key={key} title={title} description={desc}>
          <Switch checked={d.features[key]} onChange={v => set({ features: { ...d.features, [key]: v } })} />
        </Setting>
      ))}
    </Card>
  )
}

/* ---------- Live & call limits ---------- */

function LimitsTab({ d, set }) {
  const lim = patch => set({ limits: { ...d.limits, ...patch } })
  return (
    <Card title="Limits" subtitle="How far a host's lives, rooms and calls can stretch.">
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
  )
}

const limitsError = d => {
  const { maxGuestsInLive, maxRoomSeats, ringTimeoutSecs, maxCallsAtOnce } = d.limits
  if (!(maxGuestsInLive >= 0 && maxGuestsInLive <= 8)) return 'Live guests must be 0–8'
  if (!(maxRoomSeats >= 2 && maxRoomSeats <= 16)) return 'Room seats must be 2–16'
  if (!(ringTimeoutSecs >= 10 && ringTimeoutSecs <= 90)) return 'Ring timeout must be 10–90 seconds'
  if (!(Number.isInteger(maxCallsAtOnce) && maxCallsAtOnce >= 1 && maxCallsAtOnce <= 4)) return 'Callers at once must be 1–4'
  return null
}

const PANELS = {
  apply: [HostApplyTab, hostApplyError],
  features: [HostFeaturesTab, () => null],
  limits: [LimitsTab, limitsError],
  support: [SupportTab, supportError],
}

export default function HostAppSettingsPage() {
  const { db, me, configMeta } = useStore()
  const [tab, setTab] = useState('apply')
  const settings = db.config.settings
  const current = TABS.find(t => t.value === tab)
  const [Panel, validate] = PANELS[tab]
  const support = settings.support || {}

  return (
    <>
      <PageHeader
        title="Host app settings"
        subtitle="Applications, hosting features, live and call limits, and the help hosts see. Saved changes reach every app within a minute."
        actions={
          canAccess(me, 'settings') ? (
            <Link className="a-btn ghost" to="/admin/settings">
              App settings
            </Link>
          ) : null
        }
      />
      <div style={{ marginBottom: 16 }}>
        <Warn tone="info">
          Maintenance, app versions, login, OTP and moderation cover users too, so they aren’t set here
          {canAccess(me, 'settings') ? <> — they live on <Link to="/admin/settings">App settings</Link>.</> : '.'}
        </Warn>
      </div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      {tab === 'support' ? (
        <Card title="Contact details" subtitle="One shared set for the whole of REBU, edited on App settings → Help & support.">
          <div className="a-grid c2">
            <Field label="Support email">
              <Input value={support.email || '—'} readOnly disabled />
            </Field>
            <Field label="Support hours">
              <Input value={support.hours || '—'} readOnly disabled />
            </Field>
          </div>
        </Card>
      ) : null}

      <ScopedEditor
        key={tab}
        paths={current.paths}
        audience={current.audience}
        settings={settings}
        meta={configMeta.settings}
        Panel={Panel}
        validate={validate}
        extra={{ audience: 'host', contact: false }}
      />
    </>
  )
}
