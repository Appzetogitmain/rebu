import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { errorText } from '../../api/client'
import SaveBar from '../../components/SaveBar'
import { Badge, Button, Card, Empty, Field, Input, Switch } from '../../components/ui'
import { canAccess } from '../../routes/nav'
import { inr } from '../../utils/format'

const LIMITS = ['minWithdraw', 'maxWithdrawPerDay', 'payoutTime']

const toForm = c => ({
  minWithdraw: String(c.economy.minWithdraw),
  maxWithdrawPerDay: String(c.economy.maxWithdrawPerDay),
  payoutTime: c.economy.payoutTime,
  maxPerDay: String(c.withdrawal.maxPerDay),
  terms: c.withdrawal.terms,
})

const whole = v => (String(v).trim() === '' ? NaN : Number(v))

/** Withdrawal limits and the terms hosts read on the Withdraw screen. */
export default function WithdrawalRules() {
  const { db, me, setConfig } = useStore()
  const toast = useToast()
  const { config } = db
  const saved = toForm(config)
  const [form, setForm] = useState(saved)
  const [saving, setSaving] = useState(false)
  // The rupee limits are part of Economy, which has its own permission.
  const canLimits = canAccess(me, 'economy')

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const setTerm = (i, patch) => set('terms', form.terms.map((t, n) => (n === i ? { ...t, ...patch } : t)))
  const move = (i, by) => {
    const terms = [...form.terms]
    const [t] = terms.splice(i, 1)
    terms.splice(i + by, 0, t)
    set('terms', terms)
  }

  const min = whole(form.minWithdraw)
  const max = whole(form.maxWithdrawPerDay)
  const perDay = whole(form.maxPerDay)
  const count = n => Number.isInteger(n) && n >= 0
  const errors = {
    minWithdraw: count(min) ? null : 'Enter a whole amount',
    maxWithdrawPerDay: !count(max) ? 'Enter a whole amount' : max < min ? 'Can’t be less than the minimum' : null,
    payoutTime: form.payoutTime.trim() ? null : 'Required',
    maxPerDay: count(perDay) && perDay <= 100 ? null : 'Enter 0 to 100',
  }
  const badTerms = form.terms.filter(t => t.text.trim().length < 2).length
  const invalid = Object.values(errors).filter(Boolean).length + badTerms

  const limitsChanged = LIMITS.filter(k => form[k] !== saved[k]).length
  const termsChanged = JSON.stringify(form.terms) !== JSON.stringify(saved.terms) ? 1 : 0
  const rulesChanged = (form.maxPerDay !== saved.maxPerDay ? 1 : 0) + termsChanged
  const changes = limitsChanged + rulesChanged

  const save = async () => {
    setSaving(true)
    try {
      if (limitsChanged) await setConfig('economy', e => ({ ...e, minWithdraw: min, maxWithdrawPerDay: max, payoutTime: form.payoutTime.trim() }))
      if (rulesChanged) await setConfig('withdrawal', { maxPerDay: perDay, terms: form.terms.map(t => ({ ...t, text: t.text.trim() })) })
      setForm(f => ({ ...f, payoutTime: f.payoutTime.trim(), terms: f.terms.map(t => ({ ...t, text: t.text.trim() })) }))
      toast('Saved. Hosts see the new rules now.')
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  const preview = text =>
    text
      .replaceAll('{min}', inr(count(min) ? min : 0))
      .replaceAll('{maxAmount}', inr(count(max) ? max : 0))
      .replaceAll('{perDay}', perDay ? String(perDay) : 'unlimited')
      .replaceAll('{payoutTime}', form.payoutTime)

  return (
    <div className="a-stack" style={{ gap: 20 }}>
      <Card title="Withdrawal limits" subtitle={canLimits ? 'Checked by the server on every request' : 'The ₹ limits and payout time need the Economy permission'}>
        <div className="a-grid c4">
          <Field label="Minimum withdrawal" error={errors.minWithdraw}>
            <Input type="number" min={0} affix="₹" disabled={!canLimits} value={form.minWithdraw} onChange={e => set('minWithdraw', e.target.value)} />
          </Field>
          <Field label="Withdrawals per day" hint="0 = no limit. Rejected requests don’t count." error={errors.maxPerDay}>
            <Input type="number" min={0} value={form.maxPerDay} onChange={e => set('maxPerDay', e.target.value)} />
          </Field>
          <Field label="Max amount per day" error={errors.maxWithdrawPerDay}>
            <Input type="number" min={0} affix="₹" disabled={!canLimits} value={form.maxWithdrawPerDay} onChange={e => set('maxWithdrawPerDay', e.target.value)} />
          </Field>
          <Field label="Usual payout time" hint="Shown before a request is approved" error={errors.payoutTime}>
            <Input maxLength={60} disabled={!canLimits} value={form.payoutTime} onChange={e => set('payoutTime', e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card
        title="Terms & conditions"
        subtitle="Hosts read these on the Withdraw screen. {min}, {perDay}, {maxAmount} and {payoutTime} fill in from the limits above."
        actions={
          <Button
            size="sm"
            icon={Plus}
            disabled={form.terms.length >= 30}
            onClick={() => set('terms', [...form.terms, { id: `t${Date.now().toString(36)}`, text: '', active: true }])}
          >
            Add term
          </Button>
        }
      >
        {form.terms.length ? (
          <div className="a-stack">
            {form.terms.map((t, i) => (
              <div key={t.id} className="a-row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Input maxLength={500} aria-label={`Term ${i + 1}`} placeholder="Write a term" value={t.text} onChange={e => setTerm(i, { text: e.target.value })} />
                  <span className="a-small a-muted">
                    {t.text.trim().length < 2 ? 'Write the term or delete it' : preview(t.text)} {t.active ? null : <Badge>Hidden</Badge>}
                  </span>
                </div>
                <Switch checked={t.active} onChange={active => setTerm(i, { active })} />
                <Button size="sm" iconOnly icon={ArrowUp} aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                <Button size="sm" iconOnly icon={ArrowDown} aria-label="Move down" disabled={i === form.terms.length - 1} onClick={() => move(i, 1)} />
                <Button size="sm" iconOnly variant="soft-danger" icon={Trash2} aria-label="Delete term" onClick={() => set('terms', form.terms.filter((_, n) => n !== i))} />
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No terms" text="Hosts won’t see a terms section." />
        )}
      </Card>

      {changes ? <SaveBar count={changes} invalid={invalid} saving={saving} onDiscard={() => setForm(saved)} onSave={save} /> : null}
    </div>
  )
}
