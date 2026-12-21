import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import api from '../../api/client'
import RequestSummary from '../../components/admin/RequestSummary'
import StatusBadge from '../../components/project/StatusBadge'
import { formatDate, money, requestStatus } from '../../requestHelpers'
import { darkButton, fullName, plainButton } from './clientHelpers'

const CLOSED = ['accepted', 'rejected', 'canceled']

// What Anna does next on each open request.
const nextAction = {
  pending: { label: 'Write quote', hint: 'Waiting for your first quote', primary: true },
  countered: { label: 'Revise quote', hint: 'The client asked for changes', primary: true },
  quoted: { label: 'View quote', hint: 'Waiting for the client to answer' },
}

// Quote requests that need Anna (no quote yet, or the client asked for changes) first, then quotes waiting for the
// client. Each opens the request's page, where quotes are written and every version is kept.
function Quotes() {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showClosed, setShowClosed] = useState(false)

  useEffect(() => {
    api
      .get('/admin/requests')
      .then(({ data }) => setRequests(data.requests))
      .catch(() => setError('Could not load quote requests. Please refresh the page.'))
      .finally(() => setLoading(false))
  }, [])

  const order = { pending: 0, countered: 1, quoted: 2 }
  const shown = requests
    .filter((r) => showClosed || !CLOSED.includes(r.status))
    .toSorted((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3))

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium">Quotes &amp; negotiation</h1>
          <p className="mt-1 text-muted">Requests waiting for you come first. Every quote version and reply is kept.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show accepted &amp; closed
        </label>
      </div>

      {error && (
        <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {loading && <p className="mt-8 text-muted">Loading quote requests...</p>}
      {!loading && !error && shown.length === 0 && (
        <p className="mt-8 rounded-lg border border-line bg-cream px-6 py-10 text-center text-muted">
          No open quote requests. They show up here when clients send them.
        </p>
      )}

      <div className="mt-6 space-y-6">
        {shown.map((request) => {
          const action = nextAction[request.status]
          return (
            <article key={request.id} className="rounded-lg border border-line bg-cream p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="font-serif text-xl font-medium">
                      R-{request.id} ·{' '}
                      <Link to={`/admin/clients/${request.client.id}`} className="hover:text-copper hover:underline">
                        {fullName(request.client)}
                      </Link>
                    </h2>
                    <StatusBadge status={requestStatus[request.status]} />
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    Sent {formatDate(request.createdAt)} ·{' '}
                    {request.budget !== null ? `Budget ${money.format(request.budget)}` : 'No budget given'}
                    {action && ` · ${action.hint}`}
                  </p>
                </div>
                <Link to={`/admin/requests/${request.id}`} className={action?.primary ? darkButton : plainButton}>
                  {action ? action.label : 'Open'}
                </Link>
              </div>
              <div className="mt-5">
                <RequestSummary request={request} />
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}

export default Quotes
