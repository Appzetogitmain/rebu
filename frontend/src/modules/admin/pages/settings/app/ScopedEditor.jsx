// One tab's draft of `config.settings`, scoped to the fields that tab owns.
//
// The two App settings pages share the one `settings` document, so a tab never
// saves the whole of it: it saves only its own paths, grouped into one PUT per
// scope (modules/config/settingsScope.js on the server refuses anything else).
// The server merges each patch onto the live settings, so the other page's half
// of `features`, `limits` or the support lists can never be overwritten.
import { useState } from 'react'
import { useStore } from '../../../hooks/useStore'
import { useToast } from '../../../hooks/useToast'
import { errorText } from '../../../api/client'
import { SaveBar } from './shared'
import { rowInAudience, scopeOf } from './scopes'

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj)

/** A new object with `path` set to `value`, sharing everything else. */
function setPath(obj, path, value) {
  const [k, ...rest] = path.split('.')
  if (!rest.length) return { ...obj, [k]: value }
  return { ...obj, [k]: setPath(isPlain(obj?.[k]) ? obj[k] : {}, rest.join('.'), value) }
}

/** The nested subset of `settings` a tab owns, support lists cut to its audience. */
function subset(settings, paths, audience) {
  let out = {}
  for (const path of paths) {
    let v = getPath(settings, path)
    if (v === undefined) continue
    if (audience && (path === 'support.topics' || path === 'support.faqs')) v = (v || []).filter(r => rowInAudience(r, audience))
    out = setPath(out, path, v)
  }
  return out
}

/** Split a draft into one patch per scope, dropping the paths that didn't change. */
function patchesByScope(draft, saved, paths, audience) {
  const out = {}
  for (const path of paths) {
    const next = getPath(draft, path)
    if (next === undefined || same(next, getPath(saved, path))) continue
    const scope = scopeOf(path, audience)
    if (!scope) continue
    out[scope] = setPath(out[scope] || {}, path, next)
  }
  return out
}

/**
 * `Panel` gets the draft as `d` (the nested subset) and `set`, which takes a
 * shallow patch of top-level keys, exactly as the old single-page editor did.
 */
export default function ScopedEditor({ paths, audience, settings, meta, Panel, validate, extra }) {
  const { setSettingsScope, refreshConfig } = useStore()
  const toast = useToast()
  const saved = subset(settings, paths, audience)
  const [draft, setDraft] = useState(saved)
  const [busy, setBusy] = useState(false)
  const dirty = !same(draft, saved)
  const error = dirty ? validate?.(draft) ?? null : null

  const save = async () => {
    setBusy(true)
    try {
      // Re-read first: another admin may have saved the other page meanwhile,
      // and the diff that decides what to send is taken against what is live.
      const fresh = await refreshConfig()
      const patches = patchesByScope(draft, subset(fresh.settings, paths, audience), paths, audience)
      const scopes = Object.keys(patches)
      if (!scopes.length) {
        toast('Nothing to save — these settings already match')
      } else {
        for (const scope of scopes) await setSettingsScope(scope, patches[scope])
        toast('Settings saved')
      }
    } catch (e) {
      toast(errorText(e), 'error')
    }
    setBusy(false)
  }

  return (
    <>
      <Panel d={draft} set={patch => setDraft(x => ({ ...x, ...patch }))} extra={extra} />
      <SaveBar dirty={dirty} error={error} busy={busy} meta={meta} onDiscard={() => setDraft(saved)} onSave={save} />
    </>
  )
}
