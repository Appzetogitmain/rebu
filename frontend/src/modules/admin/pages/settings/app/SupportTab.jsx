// Help & support, shared by both App settings pages.
//
// There is one complaint-topic list and one FAQ list, because there is one
// ticket flow. Every row carries an audience, and each page shows only the rows
// its own app screen displays, so a host-only question can't be written on the
// user page by mistake. Rows marked "Users & hosts" appear on both pages.
import { Plus } from 'lucide-react'
import { Button, Card, Empty, Field, Input, Select, Switch, Textarea } from '../../../components/ui'
import { RowTools } from './shared'
import { SUPPORT_ICONS, newId } from './helpers'
import { AUDIENCE_OPTIONS, audienceOf } from './scopes'

const SIDE = { user: 'the user app', host: 'the host dashboard' }

export function SupportTab({ d, set, extra }) {
  const { audience, contact } = extra
  const s = d.support || {}
  const patch = p => set({ support: { ...s, ...p } })
  const topics = s.topics || []
  const faqs = s.faqs || []
  const setTopic = (i, p) => patch({ topics: topics.map((t, n) => (n === i ? { ...t, ...p } : t)) })
  const setFaq = (i, p) => patch({ faqs: faqs.map((f, n) => (n === i ? { ...f, ...p } : f)) })
  // A page may only tag a row for its own side, or for both.
  const audiences = AUDIENCE_OPTIONS.filter(o => o.value === 'both' || o.value === audience)
  const shownOn = a => (audienceOf(a) === 'both' ? 'Shown in both apps' : `Shown in ${SIDE[audienceOf(a)]} only`)

  return (
    <div className="a-stack">
      {contact ? (
        <Card title="Contact details" subtitle="One set for the whole of REBU: shown in the Contact REBU card on Help & support, to users and hosts alike.">
          <div className="a-grid c2">
            <Field label="Support email" hint="Leave empty to hide the email row">
              <Input type="email" value={s.email || ''} onChange={e => patch({ email: e.target.value })} />
            </Field>
            <Field label="WhatsApp number" hint="With country code, e.g. 919876543210. Empty hides the row.">
              <Input value={s.whatsapp || ''} maxLength={20} onChange={e => patch({ whatsapp: e.target.value })} />
            </Field>
            <Field label="Support hours">
              <Input value={s.hours || ''} maxLength={60} onChange={e => patch({ hours: e.target.value })} />
            </Field>
            <Field label="Note under the hours" hint="A short reassuring line. Empty shows nothing.">
              <Input value={s.note || ''} maxLength={200} onChange={e => patch({ note: e.target.value })} />
            </Field>
          </div>
        </Card>
      ) : null}

      <Card
        title="Complaint topics"
        subtitle={`The list people choose from before writing a ticket. This page edits the topics ${SIDE[audience]} shows. The title is saved on the ticket, so changing it only affects new tickets.`}
        actions={
          <Button
            size="sm"
            icon={Plus}
            disabled={topics.length >= 20}
            onClick={() => patch({ topics: [...topics, { id: newId('t'), title: '', sub: '', icon: 'help', active: true, audience }] })}
          >
            Add topic
          </Button>
        }
      >
        {topics.length ? (
          <div className="a-stack">
            {topics.map((t, i) => (
              <div key={t.id} className="a-stack" style={{ gap: 6 }}>
                <div className="a-row" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <div className="a-grid c2" style={{ flex: 1, minWidth: 0, gap: 8 }}>
                    <Input maxLength={40} aria-label={`Topic ${i + 1} title`} placeholder="Title, e.g. Payment issue" value={t.title} onChange={e => setTopic(i, { title: e.target.value })} />
                    <Input maxLength={80} aria-label={`Topic ${i + 1} description`} placeholder="One line under the title" value={t.sub || ''} onChange={e => setTopic(i, { sub: e.target.value })} />
                  </div>
                  <Select style={{ width: 150 }} aria-label={`Topic ${i + 1} icon`} options={SUPPORT_ICONS} value={t.icon} onChange={e => setTopic(i, { icon: e.target.value })} />
                  <Select style={{ width: 140 }} aria-label={`Topic ${i + 1} audience`} options={audiences} value={audienceOf(t)} onChange={e => setTopic(i, { audience: e.target.value })} />
                  <Switch checked={t.active} onChange={active => setTopic(i, { active })} label={`Topic ${i + 1} on`} />
                  <RowTools list={topics} i={i} label="topic" onChange={v => patch({ topics: v })} />
                </div>
                <span className="a-small a-faint">{shownOn(t)}</span>
              </div>
            ))}
            <span className="a-small a-muted">
              Switched-off topics stay here but never reach the app. {topics.filter(t => t.active).length} of {topics.length} are on.
            </span>
          </div>
        ) : (
          <Empty title="No topics" text={`People in ${SIDE[audience]} won’t be able to pick a category, so the complaint section is hidden.`} />
        )}
      </Card>

      <Card
        title="FAQ"
        subtitle={`Questions people can tap open on Help & support in ${SIDE[audience]}. With no questions switched on, the whole FAQ section is hidden.`}
        actions={
          <Button
            size="sm"
            icon={Plus}
            disabled={faqs.length >= 60}
            onClick={() => patch({ faqs: [...faqs, { id: newId('f'), q: '', a: '', active: true, audience }] })}
          >
            Add question
          </Button>
        }
      >
        {faqs.length ? (
          <div className="a-stack">
            {faqs.map((f, i) => (
              <div key={f.id} className="a-row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <div className="a-stack" style={{ flex: 1, minWidth: 0, gap: 8 }}>
                  <Input maxLength={140} aria-label={`Question ${i + 1}`} placeholder="The question" value={f.q} onChange={e => setFaq(i, { q: e.target.value })} />
                  <Textarea rows={3} maxLength={1200} aria-label={`Answer ${i + 1}`} placeholder="The answer people read when they tap it open" value={f.a} onChange={e => setFaq(i, { a: e.target.value })} />
                  <span className="a-small a-faint">{shownOn(f)}</span>
                </div>
                <Select style={{ width: 140 }} aria-label={`Question ${i + 1} audience`} options={audiences} value={audienceOf(f)} onChange={e => setFaq(i, { audience: e.target.value })} />
                <Switch checked={f.active} onChange={active => setFaq(i, { active })} label={`Question ${i + 1} on`} />
                <RowTools list={faqs} i={i} label="question" onChange={v => patch({ faqs: v })} />
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No questions" text={`The FAQ section is hidden in ${SIDE[audience]}.`} />
        )}
      </Card>
    </div>
  )
}
