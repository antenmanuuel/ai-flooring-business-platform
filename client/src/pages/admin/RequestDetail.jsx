import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import api from '../../api/client'
import QuoteBuilder from '../../components/admin/QuoteBuilder'
import RequestSummary from '../../components/admin/RequestSummary'
import MessageThread from '../../components/project/MessageThread'
import PrintButton from '../../components/project/PrintButton'
import QuoteView from '../../components/project/QuoteView'
import StatusBadge from '../../components/project/StatusBadge'
import {
  errorMessage,
  formatDate,
  formatDay,
  invoiceStatus,
  money,
  orderStatus,
  requestStatus,
} from '../../requestHelpers'
import { fullName, plainButton, redButton } from './clientHelpers'

const OPEN = ['pending', 'quoted', 'countered']

// One project for Anna (GET /api/admin/requests/:id): the request, every quote, and writing or revising a quote,
// declining the request, and links to its order and invoice.
function RequestDetail() {
  const { id } = useParams()
  const [project, setProject] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [writing, setWriting] = useState(false)
  const [declining, setDeclining] = useState(false)

  const load = useCallback(
    () =>
      api
        .get(`/admin/requests/${id}`)
        .then(({ data }) => setProject(data))
        .catch((err) => setError(err.response?.status === 404 ? 'Request not found.' : 'Could not load this request.')),
    [id],
  )
  useEffect(() => {
    load()
  }, [load])

  // Opening the project means the client's messages have been seen (once per visit, only if there are unread ones).
  const markedRead = useRef(false)
  useEffect(() => {
    if (markedRead.current || !project) return
    if (project.messages.some((m) => m.author === 'client' && !m.readAt)) {
      markedRead.current = true
      api.post(`/admin/requests/${id}/messages/read`).catch(() => {})
    }
  }, [project, id])

  async function sendMessage(body) {
    const { data } = await api.post(`/admin/requests/${id}/messages`, { body })
    setProject((current) => ({ ...current, messages: data.messages }))
  }

  if (error) {
    return (
      <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        {error}
      </p>
    )
  }
  if (!project) return <p className="text-muted">Loading request...</p>

  const { request, quotes, order, invoice } = project
  const latest = quotes[0]
  const open = OPEN.includes(request.status)

  function quoteSent() {
    setWriting(false)
    setNotice(`Quote sent. ${request.client.firstName} has been emailed.`)
    load()
  }

  return (
    <>
      <Link to="/admin/quotes" className="text-sm text-muted hover:text-copper">
        ← Quotes
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="font-serif text-4xl font-medium">R-{request.id}</h1>
        <StatusBadge status={requestStatus[request.status]} />
      </div>
      <p className="mt-1 text-muted">
        <Link to={`/admin/clients/${request.client.id}`} className="hover:text-copper hover:underline">
          {fullName(request.client)}
        </Link>{' '}
        · Sent {formatDate(request.createdAt)} ·{' '}
        {request.budget !== null ? `Budget ${money.format(request.budget)}` : 'No budget given'}
      </p>

      {notice && (
        <p role="status" className="mt-4 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {notice}
        </p>
      )}
      {request.declineReason && (
        <p className="mt-4 text-sm">
          <span className="text-muted">You declined it: </span>“{request.declineReason}”
        </p>
      )}

      <section className="mt-6 rounded-lg border border-line bg-cream p-5 sm:p-6">
        <h2 className="mb-4 font-serif text-xl font-medium">The request</h2>
        <RequestSummary request={request} />
      </section>

      {(order || invoice) && (
        <section className="mt-6 grid gap-4 sm:grid-cols-2">
          {order && (
            <div className="rounded-lg border border-line bg-cream p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-medium">Order O-{order.id}</h2>
                <StatusBadge status={orderStatus[order.status]} />
              </div>
              <p className="mt-2 text-sm text-muted">
                {order.installDate ? `Installation ${formatDay(order.installDate)}` : 'No installation date yet'}
              </p>
              <Link to="/admin/orders" className="mt-3 inline-block text-sm underline underline-offset-4 hover:text-copper">
                Manage on the Orders page
              </Link>
            </div>
          )}
          {invoice && (
            <div className="rounded-lg border border-line bg-cream p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-medium">Invoice INV-{invoice.id}</h2>
                <StatusBadge status={invoiceStatus[invoice.status]} />
              </div>
              <p className="mt-2 text-sm text-muted">
                {money.format(invoice.paid)} paid of {money.format(invoice.amount)}
              </p>
              <Link to={`/admin/bills/${invoice.id}`} className="mt-3 inline-block text-sm underline underline-offset-4 hover:text-copper">
                Open the invoice
              </Link>
            </div>
          )}
        </section>
      )}

      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-2xl font-medium">Quotes</h2>
          <div className="flex gap-2">
            {latest && (
              <PrintButton
                label="Print quote"
                title="Quote"
                number={`R-${request.id}${latest.version > 1 ? ` · version ${latest.version}` : ''}`}
                date={formatDate(latest.createdAt)}
                recipient={{
                  name: fullName(request.client),
                  lines: [`Project address: ${request.serviceAddress}`, request.client.email, request.client.phone],
                }}
              >
                <QuoteView quote={latest} client />
              </PrintButton>
            )}
          {open && !writing && (
            <>
              <button type="button" onClick={() => setDeclining(!declining)} className={redButton}>
                Decline request
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeclining(false) // one form at a time
                  setWriting(true)
                }}
                className={plainButton}
              >
                {latest ? 'Revise quote' : 'Write quote'}
              </button>
            </>
          )}
          </div>
        </div>

        {declining && <DeclineForm requestId={request.id} onDone={() => { setDeclining(false); setNotice('Request declined.'); load() }} />}
        {writing && (
          <div className="mt-4">
            <QuoteBuilder request={request} previousQuote={latest} onSent={quoteSent} onCancel={() => setWriting(false)} />
          </div>
        )}

        {quotes.length === 0 && !writing && <p className="mt-4 text-muted">No quote yet.</p>}
        <div className="mt-4 space-y-4">
          {quotes.map((quote) => (
            <QuoteView key={quote.id} quote={quote} />
          ))}
        </div>
      </section>

      <MessageThread
        messages={project.messages}
        viewer="admin"
        otherName={request.client.firstName}
        onSend={sendMessage}
      />
    </>
  )
}

// Declining with an optional reason, which the client sees and is emailed.
function DeclineForm({ requestId, onDone }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (sending) return // a double click must not send it twice
    setSending(true)
    try {
      await api.post(`/admin/requests/${requestId}/decline`, { reason })
      onDone()
    } catch (err) {
      setError(errorMessage(err, 'Could not decline the request.'))
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 rounded-lg border border-red-200 bg-red-50/40 p-4">
      <label className="block text-sm font-medium">
        Reason for the client (optional)
        <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />
      </label>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={sending} className={`mt-3 ${redButton} disabled:opacity-60`}>
        Decline and email the client
      </button>
    </form>
  )
}

export default RequestDetail
