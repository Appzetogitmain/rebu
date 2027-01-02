import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, CheckCircle2, X } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { useAdminEvent, useApi } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import { Badge, Button, Card, Confirm, Empty, ErrorState, Loading, Seg, Status } from '../../components/ui'
import { ago, dateTime } from '../../utils/format'

const LIMIT = 10

function Photos({ list, other }) {
  if (!list.length) return <span className="a-faint">No photos</span>
  return (
    <div className="a-row wrap" style={{ gap: 6 }}>
      {list.map(p => (
        <a key={p} href={p} target="_blank" rel="noreferrer" title={other.includes(p) ? 'Unchanged' : 'New photo'}>
          <img
            src={p}
            alt=""
            className="a-thumb"
            loading="lazy"
            style={{ width: 64, height: 84, display: 'block', outline: other.includes(p) ? 'none' : '2px solid var(--brand)', outlineOffset: 1 }}
          />
        </a>
      ))}
    </div>
  )
}

function Side({ title, v, other }) {
  const changed = k => JSON.stringify(v[k]) !== JSON.stringify(other[k])
  return (
    <div className="a-stack" style={{ gap: 8, minWidth: 0 }}>
      <b className="a-small a-muted" style={{ textTransform: 'uppercase', letterSpacing: '.04em' }}>
        {title}
      </b>
      <div>
        <span className="a-small a-muted">Name</span>
        <div className={changed('name') ? 'a-strong' : ''}>{v.name || '—'}</div>
      </div>
      <div>
        <span className="a-small a-muted">Photos</span>
        <Photos list={v.photos} other={other.photos} />
      </div>
      <div>
        <span className="a-small a-muted">Bio</span>
        <div className={changed('bio') ? 'a-strong' : ''} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {v.bio || <span className="a-faint">No bio</span>}
        </div>
      </div>
    </div>
  )
}

/** Hosts' changes to their public name, photos and bio, waiting for approval (Host app settings → Host applications → Approve profile edits). */
export default function HostEdits() {
  const { refreshCounts } = useStore()
  const toast = useToast()
  const [status, setStatus] = useState('pending')
  const [page, setPage] = useState(1)
  const [rejecting, setRejecting] = useState(null)
  const res = useApi('/admin/host-edits', { status, page, limit: LIMIT })
  const { reload } = res
  useAdminEvent(
    ['profileEdit:new'],
    useCallback(() => reload(), [reload]),
  )
  const items = res.data?.items
  const counts = res.data?.counts || {}
  const pages = res.data?.pages || 1

  const decide = async (e, approve, reason) => {
    try {
      await api.post(`/admin/host-edits/${e.id}/${approve ? 'approve' : 'reject'}`, approve ? {} : { reason })
      toast(approve ? `${e.after.name}’s profile is updated` : 'Change rejected — she has been told why')
    } catch (err) {
      toast(errorText(err), 'error')
    }
    setRejecting(null)
    reload()
    refreshCounts?.()
  }

  return (
    <div className="a-stack">
      <div className="a-row between wrap">
        <Seg
          options={[
            { value: 'pending', label: `Waiting${counts.pending ? ` (${counts.pending})` : ''}` },
            { value: 'approved', label: 'Approved' },
            { value: 'rejected', label: 'Rejected' },
          ]}
          value={status}
          onChange={v => {
            setStatus(v)
            setPage(1)
          }}
        />
        <span className="a-small a-muted">Users keep seeing her approved profile until you approve a change.</span>
      </div>

      {res.error && !items ? (
        <Card>
          <ErrorState error={res.error} onRetry={reload} />
        </Card>
      ) : !items ? (
        <Card>
          <Loading />
        </Card>
      ) : !items.length ? (
        <Card>
          {status === 'pending' ? (
            <Empty icon={CheckCircle2} title="All caught up" text="No profile changes are waiting." />
          ) : (
            <Empty title={`No ${status} changes`} />
          )}
        </Card>
      ) : (
        items.map(e => (
          <Card
            key={e.id}
            title={
              <span className="a-row wrap" style={{ gap: 8 }}>
                <Link to={`/admin/hosts/${e.host.id}`}>{e.host.name}</Link>
                <span className="a-small a-muted a-mono">ID {e.host.hostId}</span>
                {e.host.phone ? <span className="a-small a-muted">{e.host.phone}</span> : null}
              </span>
            }
            subtitle={
              <span title={dateTime(e.submittedAt)}>
                Sent {ago(e.submittedAt)}
                {e.status !== 'pending' ? ` · ${e.status} by ${e.reviewedBy || 'REBU'} ${e.reviewedAt ? ago(e.reviewedAt) : ''}` : ''}
              </span>
            }
            actions={
              e.status === 'pending' ? (
                <>
                  <Button size="sm" variant="soft-danger" icon={X} onClick={() => setRejecting(e)}>
                    Reject
                  </Button>
                  <Button size="sm" variant="primary" icon={Check} onClick={() => decide(e, true)}>
                    Approve
                  </Button>
                </>
              ) : (
                <Status value={e.status} />
              )
            }
          >
            <div className="a-grid c2">
              <Side title="Now (what users see)" v={e.before} other={e.after} />
              <Side title="New" v={e.after} other={e.before} />
            </div>
            {e.reason ? (
              <p className="a-small" style={{ marginTop: 12 }}>
                <Badge tone={e.status === 'rejected' ? 'danger' : 'neutral'}>Reason</Badge> {e.reason}
              </p>
            ) : null}
          </Card>
        ))
      )}

      {pages > 1 ? (
        <div className="a-row" style={{ justifyContent: 'center', gap: 10 }}>
          <Button size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
            Previous
          </Button>
          <span className="a-small a-muted">
            Page {page} of {pages}
          </span>
          <Button size="sm" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>
            Next
          </Button>
        </div>
      ) : null}

      <Confirm
        open={!!rejecting}
        title={rejecting ? `Reject ${rejecting.host.name}’s changes?` : ''}
        message="Her profile stays as it is now. She gets a notification with your reason and can send a new change."
        confirmLabel="Reject"
        danger
        reason
        reasonLabel="Reason (she sees this)"
        onClose={() => setRejecting(null)}
        onConfirm={reason => decide(rejecting, false, reason)}
      />
    </div>
  )
}
