import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ClipboardCheck, Plus, RefreshCw, RotateCcw, TriangleAlert, Wrench } from 'lucide-react'
import { useToast } from '../../hooks/useToast'
import { useApi } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import { Badge, Button, Card, Confirm, Input, PageHeader, Pending, Seg, Stat } from '../../components/ui'
import { ago, dateTime } from '../../utils/format'

const RANGES = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
]
const TONE = { ok: 'success', attention: 'danger', info: 'neutral' }
const WORD = { ok: 'OK', attention: 'Needs attention', info: 'For information' }
const FEATURE = {
  testing: { tone: 'warning', label: 'In testing' },
  approved: { tone: 'success', label: 'Approved' },
  changes: { tone: 'danger', label: 'Changes asked' },
}

function Items({ c, onFix }) {
  if (!c.items?.length) return null
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--border)' }}>
      {c.items.map(i => (
        <div key={i.id} className="a-list-row" style={{ alignItems: 'flex-start', gap: 10 }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <b className="a-strong" style={{ overflowWrap: 'anywhere' }}>
              {i.title}
            </b>
            {i.late ? (
              <>
                {' '}
                <Badge tone="danger">Waiting too long</Badge>
              </>
            ) : null}
            <span className="a-small a-muted" style={{ display: 'block', overflowWrap: 'anywhere' }}>
              {i.sub}
              {i.at ? ` · ${ago(i.at)}` : ''}
            </span>
          </span>
          <span className="a-row" style={{ gap: 6, flexShrink: 0 }}>
            {i.fix ? (
              <Button size="sm" variant="primary" icon={Wrench} onClick={() => onFix(i)}>
                {i.fix.label}
              </Button>
            ) : null}
            {i.to ? (
              <Link to={i.to} className="a-btn sm secondary">
                Open
              </Link>
            ) : null}
          </span>
        </div>
      ))}
      {c.count > c.items.length ? <p className="a-small a-muted" style={{ marginTop: 8 }}>Showing the first {c.items.length} of {c.count}.</p> : null}
    </div>
  )
}

function Features({ list, onChange }) {
  const toast = useToast()
  const [asking, setAsking] = useState(null)
  const [title, setTitle] = useState('')
  const set = async (f, status, note) => {
    try {
      await api.patch(`/admin/data-checks/features/${f.id}`, { status, note })
      toast(status === 'approved' ? `Approved: ${f.title}` : status === 'changes' ? 'Changes asked' : 'Back in testing')
      onChange()
    } catch (e) {
      toast(errorText(e), 'error')
    }
    setAsking(null)
  }
  const add = async () => {
    try {
      await api.post('/admin/data-checks/features', { title })
      setTitle('')
      onChange()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--border)' }}>
      {list.map(f => (
        <div key={f.id} className="a-list-row wrap" style={{ alignItems: 'flex-start', gap: 10 }}>
          <span style={{ flex: 1, minWidth: 200 }}>
            <b className="a-strong">{f.title}</b>{' '}
            <Badge tone={FEATURE[f.status].tone}>{FEATURE[f.status].label}</Badge>
            {f.by ? (
              <span className="a-small a-muted" style={{ display: 'block' }}>
                {FEATURE[f.status].label} by {f.by} · {dateTime(f.at)}
                {f.note ? ` — “${f.note}”` : ''}
              </span>
            ) : null}
          </span>
          <span className="a-row wrap" style={{ gap: 6 }}>
            {f.status !== 'approved' ? (
              <Button size="sm" variant="primary" icon={CheckCircle2} onClick={() => set(f, 'approved')}>
                Approve
              </Button>
            ) : null}
            {f.status !== 'changes' ? (
              <Button size="sm" icon={TriangleAlert} onClick={() => setAsking(f)}>
                Needs changes
              </Button>
            ) : null}
            {f.status !== 'testing' ? (
              <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => set(f, 'testing')}>
                Back to testing
              </Button>
            ) : null}
          </span>
        </div>
      ))}
      <div className="a-row" style={{ gap: 8, marginTop: 12 }}>
        <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Add a feature to sign off" maxLength={120} />
        <Button icon={Plus} disabled={title.trim().length < 3} onClick={add}>
          Add
        </Button>
      </div>
      <Confirm
        open={!!asking}
        title={asking ? `Changes for “${asking.title}”` : ''}
        message="It stays out of the approved list until someone approves it again."
        confirmLabel="Ask for changes"
        reason
        reasonLabel="What needs to change"
        onClose={() => setAsking(null)}
        onConfirm={note => set(asking, 'changes', note)}
      />
    </div>
  )
}

/** The client's 10 data rules, each checked live against the database. */
export default function DataChecksPage() {
  const toast = useToast()
  const [days, setDays] = useState('30')
  const [fixing, setFixing] = useState(null)
  const res = useApi('/admin/data-checks', { days })

  const fix = async () => {
    const i = fixing
    try {
      await api.post('/admin/data-checks/fix', { kind: i.fix.kind, id: i.fix.id })
      toast('Fixed')
    } catch (e) {
      toast(errorText(e), 'error')
    }
    setFixing(null)
    res.reload()
  }

  return (
    <>
      <PageHeader
        title="Data checks"
        subtitle="The client’s 10 rules for host data and money, each checked live against the database. Anything that breaks a rule is listed with a link, and a fix where one is safe."
        actions={
          <>
            <Seg options={RANGES} value={days} onChange={setDays} />
            <Button icon={RefreshCw} onClick={res.reload} disabled={res.loading}>
              {res.loading ? 'Checking…' : 'Run again'}
            </Button>
          </>
        }
      />
      <Pending res={res}>
        {d => {
          const ok = d.checks.filter(c => c.status === 'ok').length
          return (
            <>
              <div className="a-grid c3" style={{ marginBottom: 20 }}>
                <Stat label="Rules passing" value={`${ok} / ${d.checks.length}`} icon={ClipboardCheck} sub="rules 9 and 10 are signed off by people" />
                <Stat label="Need attention" value={d.attention} icon={TriangleAlert} sub={d.attention ? 'see the red rules below' : 'nothing to fix'} />
                <Stat label="Checked" value={ago(d.ranAt)} sub={`${dateTime(d.ranAt)} · last ${d.days} days`} />
              </div>
              <div className="a-stack">
                {d.checks.map(c => (
                  <Card
                    key={c.key}
                    title={
                      <span className="a-row wrap" style={{ gap: 8 }}>
                        <span>
                          {c.n}. {c.title}
                        </span>
                        <Badge tone={TONE[c.status]}>{WORD[c.status]}</Badge>
                      </span>
                    }
                    subtitle={<span lang="hi">{c.hi}</span>}
                  >
                    <p className={c.status === 'attention' ? 'a-strong a-danger' : 'a-strong'}>{c.summary}</p>
                    <details style={{ marginTop: 8 }}>
                      <summary className="a-small a-muted" style={{ cursor: 'pointer' }}>
                        How REBU makes sure
                      </summary>
                      <p className="a-small a-muted" style={{ marginTop: 6, lineHeight: 1.55 }}>
                        {c.how}
                      </p>
                    </details>
                    {c.features ? <Features list={c.features} onChange={res.reload} /> : <Items c={c} onFix={setFixing} />}
                  </Card>
                ))}
              </div>
            </>
          )
        }}
      </Pending>
      <Confirm
        open={!!fixing}
        title={fixing ? `${fixing.fix.label}?` : ''}
        message={fixing ? `${fixing.title}. ${fixing.fix.kind === 'call' ? 'Minutes already paid stay paid; nothing more is charged.' : fixing.fix.kind === 'live' ? 'The live ends for everyone watching.' : 'Her call count is set to the calls really open, so users can reach her again.'}` : ''}
        confirmLabel={fixing?.fix.label || 'Fix'}
        onClose={() => setFixing(null)}
        onConfirm={fix}
      />
    </>
  )
}
