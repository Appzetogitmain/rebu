import { useState } from 'react'
import { KeyRound, LogOut } from 'lucide-react'
import { useStore } from '../hooks/useStore'
import { useToast } from '../hooks/useToast'
import { api, errorText } from '../api/client'
import { Button, Field, Input, Modal } from './ui'

/** Current password + new password twice. `onDone(admin)` after a change. */
function PasswordForm({ onDone, footer }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const short = next && next.length < 8 ? 'Use at least 8 characters' : null
  const differs = again && again !== next ? 'The two new passwords don’t match' : null
  const ready = current && next.length >= 8 && again === next && !busy

  const submit = async e => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const { admin } = await api.post('/admin/me/password', { current, next })
      onDone(admin)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <form className="a-stack" onSubmit={submit}>
      <Field label="Current password" hint="For a new or reset account, this is the temporary password you were given.">
        <Input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} autoFocus />
      </Field>
      <Field label="New password" error={short}>
        <Input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} />
      </Field>
      <Field label="New password again" error={differs}>
        <Input type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} />
      </Field>
      {error ? <div className="a-small" style={{ color: 'var(--danger)' }}>{error}</div> : null}
      {footer(ready, busy)}
    </form>
  )
}

/** From the account menu: change your own password. */
export function ChangePasswordModal({ open, onClose }) {
  const { refreshMe } = useStore()
  const toast = useToast()
  if (!open) return null
  return (
    <Modal open title="Change password" onClose={onClose}>
      <PasswordForm
        onDone={admin => {
          refreshMe(admin)
          toast('Password changed')
          onClose()
        }}
        footer={(ready, busy) => (
          <div className="a-row" style={{ justifyContent: 'flex-end' }}>
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" icon={KeyRound} disabled={!ready}>
              {busy ? 'Saving…' : 'Change password'}
            </Button>
          </div>
        )}
      />
    </Modal>
  )
}

/** Full screen, before anything else: a new or reset account picks its own password. */
export function FirstPasswordScreen() {
  const { me, refreshMe, logout } = useStore()
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)', padding: 16 }}>
      <div className="a-card" style={{ width: '100%', maxWidth: 420, padding: 24 }}>
        <div className="a-stack" style={{ gap: 6, marginBottom: 18 }}>
          <h2 style={{ margin: 0 }}>Choose your password</h2>
          <p className="a-muted" style={{ margin: 0 }}>
            Welcome, {me.name.split(' ')[0]}. You signed in with a temporary password. Choose your own to continue.
          </p>
        </div>
        <PasswordForm
          onDone={admin => refreshMe(admin)}
          footer={(ready, busy) => (
            <div className="a-stack" style={{ gap: 8 }}>
              <Button type="submit" variant="primary" size="lg" block icon={KeyRound} disabled={!ready}>
                {busy ? 'Saving…' : 'Save and continue'}
              </Button>
              <Button type="button" variant="ghost" block icon={LogOut} onClick={logout}>
                Sign out
              </Button>
            </div>
          )}
        />
      </div>
    </div>
  )
}
