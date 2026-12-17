import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clock, Download, EyeOff, Gift, IndianRupee, PhoneCall, Radio, Star, UsersRound } from 'lucide-react'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { serverTable, useApi, usePaging } from '../../hooks/useApi'
import { api, errorText } from '../../api/client'
import { canAccess } from '../../routes/nav'
import { Badge, Button, Card, DataTable, Empty, PageHeader, SearchInput, Seg, Select, Stat, Status, Who } from '../../components/ui'
import { CategoryChip } from '../../components/LevelChips'
import { categoryOf } from '../../utils/levels'
import { exportCsv, inr, num } from '../../utils/format'

const PERIODS = [
  { value: 'day', label: 'Today' },
  { value: 'week', label: '7 days' },
  { value: 'month', label: '30 days' },
]
const PERIOD_NAME = { day: 'today', week: 'last 7 days', month: 'last 30 days' }

function useDebounced(value, delay = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}

/** Host performance & ranking: every host's calls, lives, gifts and earnings for a period, ranked by points. */
export default function PerformancePage() {
  const { db, me } = useStore()
  const toast = useToast()
  const navigate = useNavigate()
  const [period, setPeriod] = useState('week')
  const [level, setLevel] = useState('any')
  const [q, setQ] = useState('')
  const term = useDebounced(q.trim())
  const canEdit = canAccess(me, 'hosts')

  const filters = { period, q: term || undefined, level: level === 'any' ? undefined : level }
  const pg = usePaging(filters, 20, { key: 'points', dir: 'desc' })
  const res = useApi('/admin/hosts/performance', pg.query)
  const rows = res.data?.items
  const t = res.data?.totals || {}

  const toggleRank = async r => {
    try {
      await api.patch(`/admin/hosts/${r.id}/controls`, { rankHidden: !r.rankHidden })
      toast(r.rankHidden ? `${r.name} is back in the rankings` : `${r.name} is hidden from rankings`)
      res.reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const exportAll = async () => {
    try {
      const out = []
      for (let page = 1; page <= 50; page += 1) {
        const r = await api.get('/admin/hosts/performance', { ...filters, sort: pg.sort?.key, dir: pg.sort?.dir, page, limit: 100 })
        out.push(...r.items)
        if (page >= r.pages) break
      }
      exportCsv(`rebu-host-performance-${period}.csv`, out, [
        { label: 'Rank', value: r => r.rank || '' },
        { label: 'Host ID', value: r => r.hostId },
        { label: 'Name', value: r => r.name },
        { label: 'Phone', value: r => r.phone },
        { label: 'Level', value: r => r.level },
        { label: 'Status', value: r => r.status },
        { label: 'Audio calls', value: r => r.audioCalls },
        { label: 'Video calls', value: r => r.videoCalls },
        { label: 'Call minutes', value: r => r.minutes },
        { label: 'Lives', value: r => r.lives },
        { label: 'Live hours', value: r => r.liveHours },
        { label: 'Gifts', value: r => r.gifts },
        { label: 'Points (coins)', value: r => r.points },
        { label: 'Earnings (INR)', value: r => r.earnings },
        { label: 'Rating', value: r => r.rating },
        { label: 'Hidden from rankings', value: r => (r.rankHidden ? 'yes' : '') },
      ])
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const columns = [
    {
      key: 'rank',
      label: 'Rank',
      render: r =>
        r.rankHidden ? (
          <Badge tone="warning">Hidden</Badge>
        ) : r.rank ? (
          <b className="a-strong">#{r.rank}</b>
        ) : (
          <span className="a-faint">—</span>
        ),
    },
    {
      key: 'name',
      label: 'Host',
      render: r => <Who src={r.avatar} name={r.name} sub={`ID ${r.hostId}${r.phone ? ` · ${r.phone}` : ''}`} to={canEdit ? `/admin/hosts/${r.id}` : undefined} />,
    },
    {
      key: 'level',
      label: 'Level',
      render: r => (
        <span className="a-row a-nowrap" style={{ gap: 6 }}>
          <CategoryChip category={categoryOf(db.config.hostCategories, r.level)} suffix={`· Lv ${r.level}`} />
          {r.status !== 'active' ? <Status value={r.status} /> : null}
        </span>
      ),
    },
    { key: 'audioCalls', label: 'Audio calls', align: 'right', render: r => num(r.audioCalls) },
    { key: 'videoCalls', label: 'Video calls', align: 'right', render: r => num(r.videoCalls) },
    { key: 'minutes', label: 'Call min', align: 'right', serverSort: 'minutes', render: r => num(r.minutes) },
    {
      key: 'liveHours',
      label: 'Live',
      align: 'right',
      serverSort: 'liveHours',
      render: r => (r.lives ? <span className="a-nowrap">{r.liveHours} h <span className="a-muted">· {r.lives}×</span></span> : <span className="a-faint">—</span>),
    },
    { key: 'gifts', label: 'Gifts', align: 'right', serverSort: 'gifts', render: r => num(r.gifts) },
    { key: 'points', label: 'Points', align: 'right', serverSort: 'points', render: r => <b className="a-strong">{num(r.points)}</b> },
    { key: 'earnings', label: 'Earned', align: 'right', serverSort: 'earnings', render: r => inr(r.earnings) },
    {
      key: 'rating',
      label: 'Rating',
      serverSort: 'rating',
      render: r => (
        <span className="a-row a-nowrap" style={{ gap: 4 }}>
          <Star size={14} color="var(--coin)" fill="var(--coin)" />
          {Number(r.rating).toFixed(1)}
        </span>
      ),
    },
    ...(canEdit
      ? [
          {
            key: 'act',
            label: '',
            render: r => (
              <Button
                size="sm"
                variant="ghost"
                icon={EyeOff}
                onClick={e => {
                  e.stopPropagation()
                  toggleRank(r)
                }}
              >
                {r.rankHidden ? 'Show in ranking' : 'Hide from ranking'}
              </Button>
            ),
          },
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title="Host performance"
        subtitle="Calls, live time, gifts and earnings for every host. Rank is the order by points (coins users spent on her calls, gifts and tickets), the same order hosts see in the app. Hidden hosts are left out of every ranking."
        actions={
          <Button icon={Download} disabled={!rows?.length} onClick={exportAll}>
            Export CSV
          </Button>
        }
      />

      <div className="a-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 20 }}>
        <Stat label="Active hosts" value={num(t.active || 0)} icon={UsersRound} sub={`of ${num(res.data?.hosts || 0)} · took a call or went live`} />
        <Stat label="Paid calls" value={num(t.calls || 0)} icon={PhoneCall} sub={PERIOD_NAME[period]} />
        <Stat label="Call minutes" value={num(t.minutes || 0)} icon={Clock} sub={PERIOD_NAME[period]} />
        <Stat label="Live hours" value={num(t.liveHours || 0)} icon={Radio} sub={PERIOD_NAME[period]} />
        <Stat label="Gifts received" value={num(t.gifts || 0)} icon={Gift} sub={PERIOD_NAME[period]} />
        <Stat label="Host earnings" value={inr(t.earnings || 0)} icon={IndianRupee} sub="net, after commission" />
      </div>

      <Card padded={false}>
        <DataTable
          rows={rows}
          columns={columns}
          {...serverTable(pg, res)}
          onRowClick={canEdit ? r => navigate(`/admin/hosts/${r.id}`) : undefined}
          toolbar={
            <>
              <SearchInput value={q} onChange={setQ} placeholder="Name, Host ID, phone" />
              <Seg options={PERIODS} value={period} onChange={setPeriod} />
              <Select
                value={level}
                onChange={e => setLevel(e.target.value)}
                options={[
                  { value: 'any', label: 'All levels' },
                  ...db.config.hostLevels.map(l => ({ value: String(l.level), label: `Level ${l.level} · ${categoryOf(db.config.hostCategories, l.level)?.name || ''}` })),
                ]}
              />
            </>
          }
          empty={q ? <Empty title="No hosts found" text="Try a name, a 6-character Host ID or a phone number." /> : <Empty title="No hosts yet" />}
        />
      </Card>
    </>
  )
}
