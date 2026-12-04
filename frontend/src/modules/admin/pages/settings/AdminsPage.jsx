import { useMemo, useState } from 'react'
import { Check, Copy, KeyRound, Lock, Pencil, Plus, Power, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { useApi } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import { Badge, Button, Card, Confirm, DataTable, Empty, ErrorState, Field, Input, Modal, PageHeader, Select, Status, Tabs, Textarea, Who } from '../../components/ui'
import { ago } from '../../utils/format'
import { NAV, SUPER_ADMIN } from '../../routes/nav'

// Sidebar groups, as the role editor shows them (one tick box per sidebar page).
const GROUPS = NAV.map(g => ({ title: g.title, items: g.items.map(i => ({ page: i.page, label: i.label, icon: i.icon })) }))
const PAGE_LABEL = Object.fromEntries(GROUPS.flatMap(g => g.items.map(i => [i.page, i.label])))
const pageCount = pages => (pages === '*' ? 'Every page' : `${pages.length} page${pages.length === 1 ? '' : 's'}`)

/** Sign-in details shown once, with a copy button. */
function Credentials({ title, intro, admin, roleName, password, onClose }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`REBU admin panel\nEmail: ${admin.email}\nTemporary password: ${password}\nYou'll be asked to choose your own password when you sign in.`)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="a-stack">
        <p className="a-muted">{intro}</p>
        <dl className="a-dl">
          <dt>Email</dt>
          <dd>{admin.email}</dd>
          <dt>Role</dt>
          <dd>{roleName}</dd>
          <dt>Temporary password</dt>
          <dd>
            <span className="a-mono a-strong" style={{ fontSize: 15, letterSpacing: 0.5 }}>{password}</span>
          </dd>
        </dl>
        <Button icon={copied ? Check : Copy} onClick={copy}>
          {copied ? 'Copied' : 'Copy sign-in details'}
        </Button>
        <div className="a-row a-small a-muted">
          <KeyRound size={15} /> This password is shown only once. At their first sign-in they must choose their own.
        </div>
      </div>
    </Modal>
  )
}

function AddModal({ admins, roles, onClose, onAdded }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState(roles.find(r => !r.builtIn)?.key || SUPER_ADMIN)
  const [busy, setBusy] = useState(false)
  const picked = roles.find(r => r.key === role)

  const e = email.trim().toLowerCase()
  const emailError = !e ? null : !/^\S+@\S+\.\S+$/.test(e) ? 'Enter a valid email' : admins.some(a => a.email.toLowerCase() === e) ? 'An admin with this email already exists' : null
  const valid = name.trim().length >= 2 && e && !emailError && picked && !busy

  return (
    <Modal
      open
      title="Add sub-admin"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon={UserPlus}
            disabled={!valid}
            onClick={async () => {
              setBusy(true)
              const ok = await onAdded({ name: name.trim(), email: e, role })
              if (!ok) setBusy(false)
            }}
          >
            {busy ? 'Adding…' : 'Add sub-admin'}
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <Field label="Full name">
          <Input value={name} onChange={ev => setName(ev.target.value)} placeholder="Priya Nair" autoFocus />
        </Field>
        <Field label="Email" hint="They sign in to the admin panel with this email." error={emailError}>
          <Input type="email" value={email} onChange={ev => setEmail(ev.target.value)} placeholder="name@company.com" />
        </Field>
        <Field
          label="Role"
          hint={picked ? (picked.pages === '*' ? 'Full access to every page, including sub-admins and roles.' : `Can open: ${picked.pages.map(p => PAGE_LABEL[p] || p).join(', ')}`) : null}
        >
          <Select value={role} onChange={ev => setRole(ev.target.value)} options={roles.map(r => ({ value: r.key, label: r.name }))} />
        </Field>
        <div className="a-row a-small a-muted">
          <KeyRound size={15} /> A temporary password is created and shown to you once.
        </div>
      </div>
    </Modal>
  )
}

/** Create or edit a role: a name, a note, and a tick box for each sidebar page. */
function RoleEditor({ role, roles, assignable, onClose, onSaved }) {
  const [name, setName] = useState(role?.name || '')
  const [description, setDescription] = useState(role?.description || '')
  const [pages, setPages] = useState(() => new Set(role?.pages || []))
  const [busy, setBusy] = useState(false)
  const can = new Set(assignable)

  const n = name.trim()
  const nameError = n && roles.some(r => r.id !== role?.id && r.name.toLowerCase() === n.toLowerCase()) ? 'A role with this name already exists' : null
  const valid = n.length >= 2 && !nameError && pages.size > 0 && !busy
  const toggle = p => setPages(s => {
    const x = new Set(s)
    x.has(p) ? x.delete(p) : x.add(p)
    return x
  })
  const setGroup = (items, on) => setPages(s => {
    const x = new Set(s)
    items.forEach(i => (on ? x.add(i.page) : x.delete(i.page)))
    return x
  })

  return (
    <Modal
      open
      wide
      title={role ? `Edit role: ${role.name}` : 'Create role'}
      onClose={onClose}
      footer={
        <>
          <span className="a-muted a-small" style={{ marginRight: 'auto' }}>
            {pages.size} of {assignable.length} pages selected
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon={Check}
            disabled={!valid}
            onClick={async () => {
              setBusy(true)
              const ok = await onSaved({ name: n, description: description.trim(), pages: assignable.filter(p => pages.has(p)) })
              if (!ok) setBusy(false)
            }}
          >
            {busy ? 'Saving…' : role ? 'Save role' : 'Create role'}
          </Button>
        </>
      }
    >
      <div className="a-stack">
        <div className="a-grid c2">
          <Field label="Role name" error={nameError}>
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="Gift manager" maxLength={40} autoFocus />
          </Field>
          <Field label="What this role is for (optional)">
            <Textarea rows={1} value={description} onChange={e => setDescription(e.target.value)} placeholder="Adds and prices gifts" maxLength={200} />
          </Field>
        </div>
        <div>
          <div className="a-label" style={{ marginBottom: 4 }}>Pages this role can open</div>
          <div className="a-small a-muted">Tick a page to show it in their sidebar. They can see and change everything on it.</div>
        </div>
        <div className="a-grid c3" style={{ gap: 12 }}>
          {GROUPS.map(g => {
            const items = g.items.filter(i => can.has(i.page))
            if (!items.length) return null
            const all = items.every(i => pages.has(i.page))
            return (
              <div key={g.title} className="a-card" style={{ padding: 12, boxShadow: 'none', border: '1px solid var(--border)' }}>
                <label className="a-row" style={{ gap: 8, marginBottom: 6, cursor: 'pointer' }}>
                  <input type="checkbox" className="a-check" checked={all} onChange={() => setGroup(items, !all)} aria-label={`All of ${g.title}`} />
                  <b className="a-strong">{g.title}</b>
                </label>
                {items.map(i => (
                  <label key={i.page} className="a-row a-small" style={{ gap: 8, padding: '4px 0 4px 6px', cursor: 'pointer' }}>
                    <input type="checkbox" className="a-check" checked={pages.has(i.page)} onChange={() => toggle(i.page)} />
                    <i.icon size={15} style={{ color: 'var(--muted)' }} />
                    {i.label}
                  </label>
                ))}
              </div>
            )
          })}
        </div>
        <div className="a-row a-small a-muted">
          <Lock size={15} /> “Sub-admins & roles” is always super admin only, so nobody can give themselves more access.
        </div>
      </div>
    </Modal>
  )
}

function RolesTab({ roles, assignable, loading, onCreate, onEdit, onDelete }) {
  if (loading && !roles.length) return <Card><Empty title="Loading roles…" /></Card>
  return (
    <div className="a-grid c2" style={{ gap: 16 }}>
      {roles.map(r => (
        <Card
          key={r.id}
          title={
            <span className="a-row" style={{ gap: 8 }}>
              {r.name} {r.builtIn ? <Badge tone="brand">Built in</Badge> : null}
            </span>
          }
          subtitle={`${r.admins} admin${r.admins === 1 ? '' : 's'} · ${pageCount(r.pages)}`}
          actions={
            r.builtIn ? (
              <span className="a-row a-small a-muted" style={{ gap: 6 }}>
                <Lock size={14} /> Can’t be edited
              </span>
            ) : (
              <span className="a-row" style={{ gap: 6 }}>
                <Button size="sm" icon={Pencil} onClick={() => onEdit(r)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  icon={Trash2}
                  disabled={r.admins > 0}
                  title={r.admins > 0 ? 'Give its admins another role first' : 'Delete role'}
                  aria-label={`Delete ${r.name}`}
                  onClick={() => onDelete(r)}
                />
              </span>
            )
          }
        >
          {r.description ? <p className="a-muted" style={{ marginTop: 0 }}>{r.description}</p> : null}
          {r.pages === '*' ? (
            <span className="a-row a-small" style={{ gap: 6 }}>
              <ShieldCheck size={15} color="var(--success)" /> Every page, including Sub-admins & roles
            </span>
          ) : (
            <div className="a-row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {r.pages.map(p => (
                <Badge key={p} tone="neutral">
                  {PAGE_LABEL[p] || p}
                </Badge>
              ))}
            </div>
          )}
        </Card>
      ))}
      <button type="button" className="a-card" onClick={onCreate} style={{ border: '1px dashed var(--border)', boxShadow: 'none', minHeight: 140, display: 'grid', placeItems: 'center', cursor: 'pointer', background: 'transparent', color: 'var(--muted)' }}>
        <span className="a-row" style={{ gap: 8, fontWeight: 600 }}>
          <Plus size={18} /> Create role
        </span>
      </button>
      <div className="a-small a-muted" style={{ gridColumn: '1 / -1' }}>
        {assignable.length} pages can be given to a role. Changes apply the next time each sub-admin opens a page.
      </div>
    </div>
  )
}

export default function AdminsPage() {
  const { me } = useStore()
  const toast = useToast()
  const res = useApi('/admin/admins')
  const admins = useMemo(() => res.data?.items || [], [res.data])
  const roles = useMemo(() => res.data?.roles || [], [res.data])
  const assignable = res.data?.assignable || []
  const roleOf = key => roles.find(r => r.key === key)
  const fail = e => toast(errorText(e), 'error')
  const [tab, setTab] = useState('team')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null) // role being edited, or {} for a new one
  const [shown, setShown] = useState(null) // { title, intro, admin, password }
  const [confirm, setConfirm] = useState(null) // { kind: 'disable'|'remove'|'reset'|'role', admin?, role? }

  const activeSupers = admins.filter(a => a.role === SUPER_ADMIN && a.status === 'active')
  const lock = a => {
    if (a.id === me?.id) return 'This is you. Use “Change password” in your menu instead.'
    if (a.role === SUPER_ADMIN && a.status === 'active' && activeSupers.length <= 1) return 'The last active super admin can’t be changed'
    return null
  }

  const changeRole = async (a, role) => {
    if (role === a.role) return
    try {
      await api.patch(`/admin/admins/${a.id}`, { role })
      res.reload()
      toast(`${a.name} is now ${roleOf(role)?.name || role}`)
    } catch (e) {
      fail(e)
    }
  }
  const setStatus = async (a, status) => {
    try {
      await api.post(`/admin/admins/${a.id}/status`, { status })
      res.reload()
      toast(status === 'active' ? `${a.name} can sign in again` : `${a.name} is turned off`)
    } catch (e) {
      fail(e)
    }
  }

  const columns = [
    {
      key: 'name',
      label: 'Admin',
      sort: a => a.name,
      render: a => (
        <span className="a-row" style={{ gap: 8 }}>
          <Who src={a.avatar} name={a.name} sub={a.email} />
          {a.id === me?.id ? <Badge tone="ink">You</Badge> : null}
          {a.mustChangePassword ? <Badge tone="warning">Temporary password</Badge> : null}
        </span>
      ),
    },
    {
      key: 'role',
      label: 'Role',
      sort: a => a.roleName,
      render: a => (
        <span>
          <Badge tone={a.role === SUPER_ADMIN ? 'brand' : 'violet'}>{a.roleName}</Badge>
          <div className="a-small a-muted" style={{ marginTop: 4 }}>{pageCount(a.pages)}</div>
        </span>
      ),
    },
    { key: 'status', label: 'Status', sort: a => a.status, render: a => <Status value={a.status} /> },
    {
      key: 'lastLogin',
      label: 'Last sign-in',
      sort: a => a.lastLogin || 0,
      render: a => <span className="a-muted a-nowrap">{a.lastLogin ? ago(a.lastLogin) : 'Never'}</span>,
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: a => {
        const why = lock(a)
        return (
          <span className="a-row" style={{ gap: 6, justifyContent: 'flex-end' }} title={why || undefined}>
            <Select
              value={a.role}
              disabled={!!why}
              onChange={e => changeRole(a, e.target.value)}
              options={roles.map(r => ({ value: r.key, label: r.name }))}
              aria-label={`Role for ${a.name}`}
              style={{ width: 150, height: 32 }}
            />
            <Button size="sm" icon={KeyRound} disabled={!!why} onClick={() => setConfirm({ kind: 'reset', admin: a })}>
              Reset password
            </Button>
            {a.status === 'active' ? (
              <Button size="sm" icon={Power} disabled={!!why} onClick={() => setConfirm({ kind: 'disable', admin: a })}>
                Turn off
              </Button>
            ) : (
              <Button size="sm" icon={Power} disabled={a.id === me?.id} onClick={() => setStatus(a, 'active')}>
                Turn on
              </Button>
            )}
            <Button size="sm" variant="ghost" iconOnly icon={Trash2} disabled={!!why} onClick={() => setConfirm({ kind: 'remove', admin: a })} aria-label={`Remove ${a.name}`} />
          </span>
        )
      },
    },
  ]

  const saveRole = async body => {
    const editingRole = editing?.id ? editing : null
    try {
      if (editingRole) await api.patch(`/admin/admins/roles/${editingRole.id}`, body)
      else await api.post('/admin/admins/roles', body)
      setEditing(null)
      res.reload()
      toast(editingRole ? `Role ${body.name} saved` : `Role ${body.name} created`)
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }

  const confirmText = {
    disable: c => ({ title: `Turn off ${c.admin.name}?`, message: 'They’re signed out and can’t sign in until you turn them on again. Nothing is deleted.', label: 'Turn off' }),
    remove: c => ({ title: `Remove ${c.admin.name}?`, message: 'Their account is deleted and they lose access straight away. What they did stays in the audit log.', label: 'Remove' }),
    reset: c => ({ title: `Reset ${c.admin.name}’s password?`, message: 'Their current password stops working. You’ll get a new temporary password to give them, and they must choose their own when they next sign in.', label: 'Reset password' }),
    role: c => ({ title: `Delete the ${c.role.name} role?`, message: 'This can’t be undone. Nobody has this role right now.', label: 'Delete role' }),
  }
  const ct = confirm ? confirmText[confirm.kind](confirm) : null

  return (
    <>
      <PageHeader
        title="Sub-admins & roles"
        subtitle="Add people to the admin panel and choose which sidebar pages each role can open."
        actions={
          tab === 'team' ? (
            <Button variant="primary" icon={UserPlus} disabled={!roles.length} onClick={() => setAdding(true)}>
              Add sub-admin
            </Button>
          ) : (
            <Button variant="primary" icon={Plus} disabled={!res.data} onClick={() => setEditing({})}>
              Create role
            </Button>
          )
        }
      />
      <div style={{ marginBottom: 16 }}>
        <Tabs
          tabs={[
            { value: 'team', label: 'Sub-admins', count: admins.length },
            { value: 'roles', label: 'Roles', count: roles.length },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {res.error && !res.data ? (
        <Card>
          <ErrorState error={res.error} onRetry={res.reload} />
        </Card>
      ) : tab === 'team' ? (
        <Card
          title="Everyone who can sign in to the admin panel"
          subtitle={`${admins.length} admins · ${admins.filter(a => a.status === 'active').length} active · ${activeSupers.length} super admin${activeSupers.length === 1 ? '' : 's'}`}
          padded={false}
        >
          <DataTable rows={admins} columns={columns} loading={res.loading} initialSort={{ key: 'name', dir: 'asc' }} />
        </Card>
      ) : (
        <RolesTab roles={roles} assignable={assignable} loading={res.loading} onCreate={() => setEditing({})} onEdit={setEditing} onDelete={r => setConfirm({ kind: 'role', role: r })} />
      )}

      {adding ? (
        <AddModal
          admins={admins}
          roles={roles}
          onClose={() => setAdding(false)}
          onAdded={async body => {
            try {
              const r = await api.post('/admin/admins', body)
              setAdding(false)
              res.reload()
              setShown({ title: 'Sub-admin added', intro: `Send these sign-in details to ${r.admin.name} privately, for example by WhatsApp. Don’t post them in a group.`, admin: r.admin, password: r.tempPassword })
              return true
            } catch (e) {
              fail(e)
              return false
            }
          }}
        />
      ) : null}

      {editing ? <RoleEditor role={editing.id ? editing : null} roles={roles.filter(r => !r.builtIn)} assignable={assignable} onClose={() => setEditing(null)} onSaved={saveRole} /> : null}

      {shown ? <Credentials {...shown} roleName={shown.admin.roleName} onClose={() => setShown(null)} /> : null}

      <Confirm
        open={!!confirm}
        title={ct?.title}
        message={ct?.message}
        confirmLabel={ct?.label}
        danger={confirm?.kind !== 'reset'}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm
          setConfirm(null)
          try {
            if (c.kind === 'remove') {
              await api.del(`/admin/admins/${c.admin.id}`)
              toast(`${c.admin.name} removed`)
            } else if (c.kind === 'disable') {
              return setStatus(c.admin, 'disabled')
            } else if (c.kind === 'reset') {
              const r = await api.post(`/admin/admins/${c.admin.id}/reset-password`)
              setShown({ title: 'New temporary password', intro: `Send this to ${c.admin.name} privately. Their old password no longer works.`, admin: r.admin, password: r.tempPassword })
            } else if (c.kind === 'role') {
              await api.del(`/admin/admins/roles/${c.role.id}`)
              toast(`Role ${c.role.name} deleted`)
            }
            res.reload()
          } catch (e) {
            fail(e)
          }
        }}
      />
    </>
  )
}
