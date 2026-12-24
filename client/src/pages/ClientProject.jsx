import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import api from '../api/client'
import { useAuth } from '../auth/AuthContext'
import RequestRoomsTable from '../components/RequestRoomsTable'
import SiteHeader from '../components/SiteHeader'
import InvoicePrint from '../components/project/InvoicePrint'
import MessageThread from '../components/project/MessageThread'
import PrintButton from '../components/project/PrintButton'
import QuoteAnswer from '../components/project/QuoteAnswer'
import QuoteView from '../components/project/QuoteView'
import StatusBadge from '../components/project/StatusBadge'
import {
  clientRequestStatus,
  errorMessage,
  formatDate,
  formatDay,
  invoiceStatus,
  money,
  orderStatus,
  paymentMethodLabel,
} from '../requestHelpers'

const CANCELABLE = ['pending', 'quoted', 'countered']

// What happens next, at the top of the page.
function nextStep({ request, order }) {
  switch (request.status) {
    case 'pending':
      return 'Anna is reviewing your request. She will send you an itemized quote, and it will show up here.'
    case 'quoted':
      return 'Your quote is ready. Look it over below, then accept it, ask for changes, or decline.'
    case 'countered':
      return 'You asked for changes. Anna will send you a revised quote.'
    case 'accepted':
      if (order?.installDate && order.status === 'scheduled') {
        return `Your installation is scheduled for ${formatDay(order.installDate)}.`
      }
      if (order?.status === 'completed') return 'Your floor is installed. Thank you for choosing Anna Flooring!'
      return 'Thanks for accepting! Anna will schedule your installation and email you the date.'
    case 'rejected':
      return request.declineReason
        ? `Anna isn't able to take on this request: “${request.declineReason}”`
        : 'This request was declined.'
    case 'canceled':
      return 'You canceled this request.'
    default:
      return null
  }
}

// Only logged-in clients can open a project. Anna is sent to her dashboard.
function ClientProject() {
  const { client, loading } = useAuth()
  const location = useLocation()

  if (loading) return null
  if (!client) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (client.role === 'admin') return <Navigate to="/admin" replace />

  return <ProjectDetails client={client} />
}

// "Prepared for" on printed quotes and invoices.
const recipientOf = (client, request) => ({
  name: `${client.firstName} ${client.lastName}`,
  lines: [`Project address: ${request.serviceAddress}`, client.email, client.phone],
})

// One of the client's projects (GET /api/client/requests/:id): the request, Anna's quotes, the order and the invoice.
function ProjectDetails({ client }) {
  const { id } = useParams()
  const location = useLocation()
  const [project, setProject] = useState(null)
  const [error, setError] = useState('')
  // A notice from the edit page ("Your changes are saved.") or from an action here.
  const [notice, setNotice] = useState(location.state?.notice ?? '')
  const markedRead = useRef(false)

  const load = useCallback(
    () =>
      api
        .get(`/client/requests/${id}`)
        .then(({ data }) => setProject(data))
        .catch((err) =>
          setError(err.response?.status === 404 ? 'Project not found.' : 'Could not load this project. Please refresh the page.'),
        ),
    [id],
  )
  useEffect(() => {
    load()
  }, [load])

  // Opening the project means Anna's messages have been seen (once per visit, only if there are unread ones).
  useEffect(() => {
    if (markedRead.current || !project) return
    if (project.messages.some((m) => m.author === 'admin' && !m.readAt)) {
      markedRead.current = true
      api.post(`/client/requests/${id}/messages/read`).catch(() => {})
    }
  }, [project, id])

  async function sendMessage(body) {
    const { data } = await api.post(`/client/requests/${id}/messages`, { body })
    setProject({ ...project, messages: data.messages })
  }

  async function cancel() {
    if (!window.confirm('Cancel this request? Anna will be told.')) return
    try {
      await api.post(`/client/requests/${id}/cancel`)
      setNotice('Your request has been canceled.')
      load()
    } catch (err) {
      setError(errorMessage(err, 'Could not cancel the request.'))
    }
  }

  const answered = (action) => {
    const messages = {
      accept: 'Thank you! Anna has been told, and she will schedule your installation.',
      counter: 'Sent. Anna will look at your changes and send a revised quote.',
      decline: 'You declined the quote. Anna has been told.',
    }
    setNotice(messages[action])
    load()
  }

  const request = project?.request
  const [current, ...earlier] = project?.quotes ?? []
  const status = request && clientRequestStatus[request.status]

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pt-4 pb-20 sm:px-6">
        <Link to="/client" className="text-sm text-muted hover:text-copper">
          ← My dashboard
        </Link>

        {error && (
          <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </p>
        )}

        {request && (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <h1 className="font-serif text-4xl font-medium tracking-tight">
                {request.rooms.map((room) => room.name).join(', ')}
              </h1>
              <span className={`rounded px-2 py-0.5 text-sm ${status.className}`}>{status.label}</span>
            </div>
            <p className="mt-2 text-muted">
              R-{request.id} · {request.totalArea.toLocaleString('en-US')} sq ft · Sent {formatDate(request.createdAt)}
            </p>

            {notice && (
              <p role="status" className="mt-6 rounded-lg border border-green-200 bg-green-50 px-5 py-4 text-green-900">
                {notice}
              </p>
            )}
            {!notice && nextStep(project) && (
              <p className="mt-6 rounded-lg border border-line bg-white/60 px-5 py-4">{nextStep(project)}</p>
            )}

            {current && (
              <section className="mt-10">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-2xl font-medium">Your quote</h2>
                  <PrintButton
                    label="Print quote"
                    title="Quote"
                    number={`R-${request.id}${current.version > 1 ? ` · version ${current.version}` : ''}`}
                    date={formatDate(current.createdAt)}
                    recipient={recipientOf(client, request)}
                  >
                    <QuoteView quote={current} client />
                  </PrintButton>
                </div>
                <div className="mt-4">
                  <QuoteView quote={current} client />
                </div>
                {current.status === 'sent' && request.status === 'quoted' && (
                  <QuoteAnswer requestId={request.id} quote={current} onAnswered={answered} />
                )}
                {earlier.length > 0 && (
                  <details className="mt-4">
                    <summary className="cursor-pointer text-sm text-muted hover:text-copper">
                      Earlier quotes ({earlier.length})
                    </summary>
                    <div className="mt-3 space-y-3">
                      {earlier.map((quote) => (
                        <QuoteView key={quote.id} quote={quote} client />
                      ))}
                    </div>
                  </details>
                )}
              </section>
            )}

            {project.order && (
              <section className="mt-10">
                <h2 className="font-serif text-2xl font-medium">Installation</h2>
                <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border border-line bg-white/60 px-5 py-4">
                  <StatusBadge status={orderStatus[project.order.status]} client />
                  <span>
                    {project.order.installDate
                      ? `${formatDay(project.order.installDate)}`
                      : 'Anna will email you the date.'}
                  </span>
                </div>
              </section>
            )}

            {project.invoice && (
              <InvoiceSection
                invoice={project.invoice}
                print={
                  <PrintButton
                    label="Print invoice"
                    title="Invoice"
                    number={`INV-${project.invoice.id}`}
                    date={formatDate(project.invoice.createdAt)}
                    recipient={recipientOf(client, request)}
                  >
                    <InvoicePrint invoice={project.invoice} quote={project.quotes.find((q) => q.status === 'accepted')} />
                  </PrintButton>
                }
              />
            )}

            <MessageThread messages={project.messages} viewer="client" otherName="Anna" onSend={sendMessage} />

            <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-2xl font-medium">Project details</h2>
              <div className="flex gap-2">
                {request.status === 'pending' && (
                  <Link
                    to={`/client/requests/${request.id}/edit`}
                    className="rounded-md border border-line bg-white px-3.5 py-2 text-sm hover:border-ink/30"
                  >
                    Change request
                  </Link>
                )}
                {CANCELABLE.includes(request.status) && (
                  <button type="button" onClick={cancel} className="rounded-md border border-red-300 bg-white px-3.5 py-2 text-sm text-red-700 hover:border-red-500">
                    Cancel request
                  </button>
                )}
              </div>
            </div>
            <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted">Service address</dt>
                  <dd className="mt-1">{request.serviceAddress}</dd>
                </div>
                <div>
                  <dt className="text-muted">Preferred installation</dt>
                  <dd className="mt-1">{request.preferredDate ? formatDay(request.preferredDate) : 'Flexible'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Budget</dt>
                  <dd className="mt-1">{request.budget !== null ? money.format(request.budget) : 'Not given'}</dd>
                </div>
              </dl>

            <h2 className="mt-10 font-serif text-2xl font-medium">Rooms &amp; flooring</h2>
            <div className="mt-4">
              <RequestRoomsTable rooms={request.rooms} totalArea={request.totalArea} />
            </div>

            {request.notes && (
              <>
                <h2 className="mt-10 font-serif text-2xl font-medium">Notes for Anna</h2>
                <p className="mt-3">“{request.notes}”</p>
              </>
            )}

            {request.photos.length > 0 && (
              <>
                <h2 className="mt-10 font-serif text-2xl font-medium">Photos</h2>
                <div className="mt-4 flex flex-wrap gap-3">
                  {request.photos.map((url, i) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer" title="Open full size">
                      <img
                        src={url}
                        alt={`Photo ${i + 1} of this project`}
                        className="h-28 w-28 rounded-md border border-line object-cover hover:opacity-90"
                      />
                    </a>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}

// The invoice: amount, what's paid and owed, the due date, and each payment Anna recorded.
function InvoiceSection({ invoice, print }) {
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-serif text-2xl font-medium">Invoice INV-{invoice.id}</h2>
        <StatusBadge status={invoiceStatus[invoice.status]} />
        <span className="ml-auto">{print}</span>
      </div>
      <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted">Amount</dt>
          <dd className="mt-1 font-serif text-xl">{money.format(invoice.amount)}</dd>
        </div>
        <div>
          <dt className="text-muted">Paid</dt>
          <dd className="mt-1 font-serif text-xl">{money.format(invoice.paid)}</dd>
        </div>
        <div>
          <dt className="text-muted">Left to pay</dt>
          <dd className="mt-1 font-serif text-xl">{money.format(invoice.balance)}</dd>
        </div>
        <div>
          <dt className="text-muted">Due</dt>
          <dd className="mt-1">
            {invoice.dueDate ? formatDay(invoice.dueDate) : 'On completion'}
            {invoice.overdue && <span className="ml-2 text-xs font-medium text-red-700">Overdue</span>}
          </dd>
        </div>
      </dl>
      {invoice.payments.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-white/60 text-sm">
          {invoice.payments.map((p) => (
            <li key={p.id} className="flex justify-between px-4 py-2">
              <span>
                {formatDay(p.paidOn)} · {paymentMethodLabel[p.method]}
              </span>
              <span>{money.format(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default ClientProject
