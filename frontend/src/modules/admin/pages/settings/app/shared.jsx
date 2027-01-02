// Pieces both App settings pages use: small editors, the save bar and the
// warning banner. Kept here so the user and host pages stay in one visual
// language without either copying the other.
import { useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { ago } from '../../../utils/format'
import { Button, Input } from '../../../components/ui'
import { moved } from './helpers'

/** Number field that keeps the draft numeric. */
export function NumInput({ value, onChange, min = 0, max, affix, step = 1 }) {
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
export function ChipEditor({ values, onChange, placeholder, lower }) {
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

export function SaveBar({ dirty, error, busy, meta, onDiscard, onSave }) {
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

export function Warn({ tone = 'warning', children }) {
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

/** Reorder / delete buttons shared by the topic and FAQ rows. */
export function RowTools({ list, i, onChange, label }) {
  return (
    <>
      <Button size="sm" iconOnly icon={ArrowUp} aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => onChange(moved(list, i, -1))} />
      <Button size="sm" iconOnly icon={ArrowDown} aria-label={`Move ${label} down`} disabled={i === list.length - 1} onClick={() => onChange(moved(list, i, 1))} />
      <Button size="sm" iconOnly variant="soft-danger" icon={Trash2} aria-label={`Delete ${label}`} onClick={() => onChange(list.filter((_, n) => n !== i))} />
    </>
  )
}
