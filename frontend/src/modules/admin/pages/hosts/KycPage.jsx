import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BadgeCheck, CheckCircle2, Clock, Hourglass, ShieldX } from 'lucide-react'
import { serverTable, useAdminEvent, useApi, usePaging } from '../../hooks/useApi'
import { Badge, Card, DataTable, Empty, PageHeader, SearchInput, Stat, Status, Tabs, Who } from '../../components/ui'
import { useStore } from '../../hooks/useStore'
import { ago, dateTime } from '../../utils/format'

const TABS = ['pending', 'verified', 'rejected', 'all']

function useDebounced(value, delay = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}

export default function KycPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { counts: badges } = useStore()
  const [tab, setTab] = useState(() => (TABS.includes(params.get('tab')) ? params.get('tab') : 'pending'))
  const [q, setQ] = useState('')
  const term = useDebounced(q.trim())

  const pg = usePaging({ status: tab === 'all' ? undefined : tab, q: term || undefined }, 20)
  const res = useApi('/admin/kyc', pg.query)
  useAdminEvent(['kyc:new', 'kyc:update'], () => res.reload())
  const rows = res.data?.items

  const verified = useApi('/admin/kyc', { status: 'verified', limit: 1 }).data?.total || 0
  const rejected = useApi('/admin/kyc', { status: 'rejected', limit: 1 }).data?.total || 0

  const columns = [
    { key: 'host', label: 'Host', render: k => <Who src={k.host?.avatar} name={k.host?.name} sub={k.aadhaar?.name && k.aadhaar.name !== k.host?.name ? `Aadhaar: ${k.aadhaar.name}` : k.host?.id} /> },
    {
      key: 'aadhaar',
      label: 'Aadhaar',
      render: k => (k.aadhaar?.last4 ? <span className="a-mono">XXXX XXXX {k.aadhaar.last4}</span> : <span className="a-faint">—</span>),
    },
    {
      key: 'bank',
      label: 'Bank account',
      render: k =>
        k.bank?.last4 ? (
          <span>
            <span className="a-mono">••{k.bank.last4}</span>
            <span className="a-small a-muted" style={{ display: 'block' }}>
              {k.bank.ifsc}
              {k.bank.bankName ? ` · ${k.bank.bankName}` : ''}
            </span>
          </span>
        ) : (
          <span className="a-faint">—</span>
        ),
    },
    { key: 'upi', label: 'UPI ID', render: k => (k.upi ? <span className="a-mono">{k.upi}</span> : <span className="a-faint">—</span>) },
    {
      key: 'nameMatch',
      label: 'Name match',
      render: k =>
        !k.aadhaar?.name || !k.bank?.holder ? (
          <span className="a-faint">—</span>
        ) : k.aadhaar.name.trim().toLowerCase() === k.bank.holder.trim().toLowerCase() ? (
          <Badge tone="success">Same name</Badge>
        ) : (
          <Badge tone="warning">Different names</Badge>
        ),
    },
    {
      key: 'submittedAt',
      label: 'Sent',
      render: k =>
        k.submittedAt ? (
          <span className="a-nowrap" title={dateTime(k.submittedAt)}>
            {ago(k.submittedAt)}
          </span>
        ) : (
          <span className="a-faint">—</span>
        ),
    },
    { key: 'status', label: 'Status', render: k => <Status value={k.status} /> },
  ]

  return (
    <>
      <PageHeader
        title="Host KYC"
        subtitle="Check each host’s Aadhaar card against the account she is paid into. Once verified, only an admin can change that account — the app shows it read-only."
      />

      <div className="a-grid c4" style={{ marginBottom: 20 }}>
        <Stat label="Waiting to be checked" value={badges?.pendingKyc || 0} icon={Hourglass} sub={badges?.pendingKyc ? 'hosts can’t withdraw yet' : 'Queue is clear'} />
        <Stat label="Verified" value={verified} icon={BadgeCheck} sub="hosts who can withdraw" />
        <Stat label="Sent back" value={rejected} icon={ShieldX} sub="waiting on the host" />
        <Stat label="Checked by hand" value="Always" icon={Clock} sub="no automatic approval" />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'pending', label: 'To check', count: badges?.pendingKyc },
          { value: 'verified', label: 'Verified', count: verified },
          { value: 'rejected', label: 'Sent back', count: rejected },
          { value: 'all', label: 'All' },
        ]}
      />

      <Card padded={false}>
        <DataTable
          key={tab}
          rows={rows}
          columns={columns}
          {...serverTable(pg, res)}
          onRowClick={k => navigate(`/admin/host-kyc/${k.host?.id || k.host}`)}
          toolbar={<SearchInput value={q} onChange={setQ} placeholder="Name, phone, last 4 digits" />}
          empty={
            q ? (
              <Empty title="No results" text="Try a different search." />
            ) : tab === 'pending' ? (
              <Empty icon={CheckCircle2} title="All caught up" text="No KYC details are waiting to be checked." />
            ) : (
              <Empty title="Nothing here yet" />
            )
          }
        />
      </Card>
    </>
  )
}
