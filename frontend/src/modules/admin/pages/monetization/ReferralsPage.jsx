import { useState } from 'react'
import { Gift, Percent, ShieldCheck, UserPlus } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { errorText } from '../../api/client'
import SaveBar from '../../components/SaveBar'
import { Card, Field, Input, PageHeader, Setting, Switch } from '../../components/ui'
import { canAccess } from '../../routes/nav'
import { inr } from '../../utils/format'

// kind: inr | pct | days
const FIELDS = [
  { path: 'hostSignupBonus', label: 'Signup bonus', kind: 'inr', hint: 'Paid once, when someone she invited is approved as a host' },
  { path: 'earningPct', label: 'Share of earnings', kind: 'pct', max: 25, hint: 'Of every paid earning of the host she invited' },
  { path: 'minHostEarnings', label: 'Pay only after the new host has earned', kind: 'inr', hint: '0 pays from her very first rupee' },
  { path: 'maxPerReferral', label: 'Most one referral can ever pay', kind: 'inr', hint: '0 means no cap' },
  { path: 'earningDays', label: 'Share lasts for', kind: 'days', hint: '0 means for as long as she hosts' },
]

const toForm = r => Object.fromEntries(FIELDS.map(f => [f.path, String(r?.[f.path] ?? '')]))
const whole = v => (String(v).trim() === '' ? NaN : Number(v))

function errorsOf(form) {
  const out = {}
  for (const f of FIELDS) {
    const n = whole(form[f.path])
    if (Number.isNaN(n) || n < 0) out[f.path] = 'Enter a number, 0 or more'
    else if (f.kind === 'pct' && n > (f.max ?? 100)) out[f.path] = `At most ${f.max ?? 100}%`
    else if (f.kind === 'days' && !Number.isInteger(n)) out[f.path] = 'Whole days only'
  }
  const cap = whole(form.maxPerReferral)
  const bonus = whole(form.hostSignupBonus)
  if (!out.maxPerReferral && cap > 0 && cap < bonus) out.maxPerReferral = 'Must be at least the signup bonus, or 0'
  return out
}

/**
 * Invite & refer. The earnings share is taken from the referred host's own
 * share, so this page says plainly what it costs her — that is the part people
 * get wrong, and it is the one number hosts will ask about.
 */
export default function ReferralsPage() {
  const { db, me, setConfig } = useStore()
  const toast = useToast()
  const saved = db.config.referral
  const [enabled, setEnabled] = useState(!!saved?.enabled)
  const [form, setForm] = useState(toForm(saved))
  const [saving, setSaving] = useState(false)
  const canEdit = canAccess(me, 'economy')

  const set = (path, v) => setForm(f => ({ ...f, [path]: v }))
  const errors = errorsOf(form)
  const invalid = Object.keys(errors).length
  const changes =
    (enabled !== !!saved?.enabled ? 1 : 0) + FIELDS.filter(f => whole(form[f.path]) !== Number(saved?.[f.path] ?? 0)).length

  const discard = () => {
    setEnabled(!!saved?.enabled)
    setForm(toForm(saved))
  }
  const save = async () => {
    setSaving(true)
    try {
      await setConfig('referral', { enabled, ...Object.fromEntries(FIELDS.map(f => [f.path, whole(form[f.path])])) })
      toast('Referral rules saved')
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  // What a ₹100 earning of a referred host actually does, so nobody has to guess.
  const pctNum = Math.max(0, Number(whole(form.earningPct)) || 0)
  const commission = db.config.economy?.commission?.video ?? 0
  const hostShare = 100 - commission
  const toReferrer = Math.round(((hostShare * pctNum) / 100) * 100) / 100

  return (
    <>
      <PageHeader
        title="Invite & refer"
        subtitle="Hosts and users share a code. Whoever signs up with it belongs to them, and pays them a share."
        crumbs={[{ label: 'Monetization' }, { label: 'Invite & refer' }]}
      />
      <div className="a-stack">
        <Card title="Referrals">
          <Setting
            title="Referrals are on"
            description="While off, codes still show in the app but nothing new is bound and nobody is paid."
          >
            <Switch checked={enabled} disabled={!canEdit} onChange={setEnabled} />
          </Setting>
        </Card>

        <Card title="What a referrer earns" subtitle="Both payments go to whoever's code the new host signed up with.">
          <div className="a-grid c2">
            {FIELDS.map(f => (
              <Field key={f.path} label={f.label} hint={f.hint} error={errors[f.path]}>
                <Input
                  className="a-mono"
                  inputMode="decimal"
                  disabled={!canEdit}
                  value={form[f.path]}
                  onChange={e => set(f.path, e.target.value)}
                  affix={f.kind === 'pct' ? '%' : f.kind === 'days' ? 'days' : '₹'}
                />
              </Field>
            ))}
          </div>
        </Card>

        <Card
          title="Who pays for it"
          subtitle="The share is taken out of the referred host's own share, exactly like an agency cut. REBU's commission is untouched."
        >
          <div className="a-stack" style={{ gap: 8 }}>
            <span className="a-row" style={{ gap: 8 }}>
              <Percent size={16} /> On a <b>{inr(100)}</b> video earning of a referred host, at {commission}% commission:
            </span>
            <span className="a-row" style={{ gap: 8 }}>
              <UserPlus size={16} /> her referrer gets <b>{inr(toReferrer)}</b>, and she keeps{' '}
              <b>{inr(Math.round((hostShare - toReferrer) * 100) / 100)}</b> instead of {inr(hostShare)}.
            </span>
            <span className="a-row a-muted a-small" style={{ gap: 8 }}>
              <ShieldCheck size={16} /> A referrer who is a host is paid in rupees she can withdraw. A referrer who is not
              a host is paid the same value in coins.
            </span>
            <span className="a-row a-muted a-small" style={{ gap: 8 }}>
              <Gift size={16} /> Agency cut and referral share stack on the same money, and together can never take more
              than the host's share.
            </span>
          </div>
        </Card>

        {!canEdit ? <span className="a-small a-muted">You can look at these rules but not change them.</span> : null}
        {changes && canEdit ? (
          <SaveBar count={changes} invalid={invalid} saving={saving} onDiscard={discard} onSave={save} />
        ) : null}
      </div>
    </>
  )
}
