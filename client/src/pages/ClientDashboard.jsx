import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import api from '../api/client'
import { useAuth } from '../auth/AuthContext'
import SiteHeader from '../components/SiteHeader'
import StatusBadge from '../components/project/StatusBadge'
import { clientRequestStatus, formatDate, formatDay, money, orderStatus, todayIso } from '../requestHelpers'

const tabs = [
  { key: 'projects', label: 'Projects', title: 'Your projects', empty: 'No projects yet. Request a quote to start one.' },
  { key: 'orders', label: 'Orders', title: 'Your orders', empty: 'No orders yet. An order is created when you accept a quote.' },
  { key: 'bills', label: 'Bills', title: 'Your bills', empty: 'No bills yet. Anna sends your invoice once the project is underway.' },
]

// The "All projects" dropdown.
const projectFilters = [
  { value: 'all', label: 'All projects', test: () => true },
  { value: 'open', label: 'Open', test: (r) => ['pending', 'quoted', 'countered'].includes(r.status) },
  { value: 'accepted', label: 'Accepted', test: (r) => r.status === 'accepted' && r.orderStatus !== 'completed' },
  { value: 'completed', label: 'Completed', test: (r) => r.orderStatus === 'completed' },
  { value: 'closed', label: 'Closed', test: (r) => ['rejected', 'canceled'].includes(r.status) },
]

const UPCOMING = ['scheduled', 'in_progress']
const SOON_DAYS = 14

// The numbers and reminders at the top, worked out from the client's projects.
function summarize(requests, today) {
  const withQuote = requests.filter((r) => r.openQuoteTotal !== null && r.openQuoteTotal !== undefined)
  const expired = (r) => Boolean(r.openQuoteValidUntil) && r.openQuoteValidUntil < today
  const owed = requests.filter((r) => Number(r.balanceDue) > 0)
  const soon = new Date(`${today}T00:00:00Z`)
  soon.setUTCDate(soon.getUTCDate() + SOON_DAYS)
  const soonIso = soon.toISOString().slice(0, 10)

  const attention = [
    ...requests
      .filter((r) => r.unreadMessages > 0)
      .map((r) => ({
        id: `message-${r.id}`,
        kind: 'New message',
        text: `Anna sent ${r.unreadMessages === 1 ? 'a message' : `${r.unreadMessages} messages`} about your ${r.roomNames}`,
        to: r.id,
      })),
    ...withQuote
      .filter((r) => !expired(r))
      .map((r) => ({ id: `quote-${r.id}`, kind: 'Quote ready', text: `Your quote for ${r.roomNames} is ready: ${money.format(r.openQuoteTotal)}`, to: r.id })),
    ...withQuote
      .filter(expired)
      .map((r) => ({ id: `expired-${r.id}`, kind: 'Quote expired', text: `Your quote for ${r.roomNames} has expired. Ask Anna for an updated one.`, to: r.id })),
    ...owed.map((r) => {
      const overdue = r.invoiceDueDate && r.invoiceDueDate < today
      const due = r.invoiceDueDate ? `, ${overdue ? 'was due' : 'due'} ${formatDay(r.invoiceDueDate)}` : ''
      return { id: `bill-${r.id}`, kind: overdue ? 'Overdue' : 'Payment due', text: `${money.format(r.balanceDue)} left to pay for ${r.roomNames}${due}`, to: r.id, urgent: overdue }
    }),
    ...requests
      .filter((r) => r.orderStatus === 'scheduled' && r.installDate && r.installDate >= today && r.installDate <= soonIso)
      .map((r) => ({ id: `install-${r.id}`, kind: 'Coming up', text: `Installation of your ${r.roomNames} on ${formatDay(r.installDate)}`, to: r.id })),
  ]

  return {
    stats: [
      { label: 'Quotes to review', value: withQuote.filter((r) => !expired(r)).length },
      { label: 'Upcoming installations', value: requests.filter((r) => UPCOMING.includes(r.orderStatus)).length },
      { label: 'Balance due', value: money.format(owed.reduce((sum, r) => sum + Number(r.balanceDue), 0)) },
      { label: 'Completed projects', value: requests.filter((r) => r.orderStatus === 'completed').length },
    ],
    attention,
  }
}

// The client's dashboard: their numbers, what needs their attention, and their projects, orders and bills.
function ClientDashboard() {
  const { client, loading } = useAuth()
  const location = useLocation()
  const [tab, setTab] = useState('projects')
  const [projectFilter, setProjectFilter] = useState('all')

  // The client's projects with where each stands (GET /api/client/requests).
  const [requests, setRequests] = useState([])
  const [requestsLoading, setRequestsLoading] = useState(true)
  const [requestsError, setRequestsError] = useState(false)
  const isClient = client?.role === 'client'
  useEffect(() => {
    if (!isClient) return
    api
      .get('/client/requests')
      .then(({ data }) => setRequests(data.requests))
      .catch(() => setRequestsError(true))
      .finally(() => setRequestsLoading(false))
  }, [isClient])

  if (loading) return null
  if (!client) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (client.role === 'admin') return <Navigate to="/admin" replace />

  const { stats, attention } = summarize(requests, todayIso())
  const current = tabs.find((t) => t.key === tab)
  const waitingForAnna = requests.filter((r) => r.status === 'pending').length
  const rows = {
    projects: requests.filter(projectFilters.find((f) => f.value === projectFilter).test),
    orders: requests.filter((r) => r.orderId),
    bills: requests.filter((r) => r.invoiceId),
  }[tab]

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-20 sm:px-6 md:pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-copper uppercase">Client dashboard</p>
            <h1 className="mt-2 font-serif text-4xl font-medium tracking-tight">Welcome back, {client.firstName}</h1>
            <p className="mt-2 text-muted">Your home. Your projects.</p>
          </div>
          <Link to="/client/request" className="rounded-md bg-espresso px-5 py-3 text-sm font-medium text-white hover:bg-espresso-dark">
            + Request a quote
          </Link>
        </div>

        <dl className="mt-8 grid grid-cols-2 gap-6 border-y border-line py-6 lg:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt className="text-sm text-muted">{stat.label}</dt>
              <dd className="mt-1 font-serif text-3xl font-medium">{stat.value}</dd>
            </div>
          ))}
        </dl>

        <h2 className="mt-10 font-serif text-2xl font-medium">Needs your attention</h2>
        {attention.length === 0 ? (
          <p className="mt-4 rounded-lg border border-line bg-white/60 px-5 py-4 text-muted">Nothing needs your attention right now.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-white/60">
            {attention.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <p>
                  <span className={`mr-3 text-xs font-semibold tracking-wide uppercase ${item.urgent ? 'text-red-700' : 'text-copper'}`}>
                    {item.kind}
                  </span>
                  {item.text}
                </p>
                <Link to={`/client/requests/${item.to}`} className="text-sm font-medium underline underline-offset-4 hover:text-copper">
                  Open
                </Link>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-10 flex gap-2 border-b border-line pb-3" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-md px-4 py-2 ${tab === t.key ? 'bg-sand font-medium text-ink' : 'text-muted hover:text-ink'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <section className="mt-6" role="tabpanel">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-serif text-2xl font-medium">{current.title}</h2>
              {tab === 'projects' && waitingForAnna > 0 && (
                <p className="mt-1 text-sm text-muted">{waitingForAnna} waiting for Anna&apos;s quote</p>
              )}
            </div>
            {tab === 'projects' && (
              <select
                aria-label="Filter projects"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="rounded-md border border-line bg-white px-3 py-2 text-sm focus:border-copper focus:ring-2 focus:ring-copper/25 focus:outline-none"
              >
                {projectFilters.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {requestsLoading ? (
            <p className="mt-6 text-muted">Loading your projects...</p>
          ) : requestsError ? (
            <p role="alert" className="mt-6 text-red-700">
              Could not load your projects. Please refresh the page.
            </p>
          ) : rows.length === 0 ? (
            <p className="mt-6 text-muted">{tab === 'projects' && requests.length > 0 ? 'No projects match this filter.' : current.empty}</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {rows.map((request) => (
                <li key={request.id} className="flex flex-wrap items-center justify-between gap-4 py-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <Link to={`/client/requests/${request.id}`} className="font-medium hover:text-copper hover:underline">
                        {tab === 'orders' ? `O-${request.orderId}` : tab === 'bills' ? `INV-${request.invoiceId}` : request.roomNames}
                      </Link>
                      {tab === 'projects' && <StatusBadge status={clientRequestStatus[request.status]} />}
                      {tab === 'orders' && <StatusBadge status={orderStatus[request.orderStatus]} client />}
                      {tab === 'bills' && (
                        <span className={`text-xs font-medium ${Number(request.balanceDue) > 0 ? 'text-copper' : 'text-green-800'}`}>
                          {Number(request.balanceDue) > 0 ? `${money.format(request.balanceDue)} left to pay` : 'Paid'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted">
                      {tab === 'projects' &&
                        `R-${request.id} · ${request.totalArea.toLocaleString('en-US')} sq ft · ${request.roomCount} ${request.roomCount === 1 ? 'room' : 'rooms'} · ${formatDate(request.createdAt)}`}
                      {tab === 'orders' &&
                        `${request.roomNames} · ${request.installDate ? `Installation ${formatDay(request.installDate)}` : 'Installation date to come'}`}
                      {tab === 'bills' && `${request.roomNames}${request.invoiceDueDate ? ` · Due ${formatDay(request.invoiceDueDate)}` : ''}`}
                    </p>
                  </div>
                  <Link
                    to={`/client/requests/${request.id}`}
                    className="rounded-md border border-line bg-white px-4 py-2 text-sm font-medium hover:border-ink/30"
                  >
                    View project →
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  )
}

export default ClientDashboard
