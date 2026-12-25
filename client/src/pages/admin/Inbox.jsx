import { useEffect, useState } from 'react'
import api from '../../api/client'
import { errorMessage, formatDate } from '../../requestHelpers'
import { plainButton } from './clientHelpers'

// Messages from the website's contact form (GET /api/admin/inbox): waiting ones first. Anna answers by email or
// phone, then marks the message handled.
function Inbox() {
  const [messages, setMessages] = useState(null)
  const [showHandled, setShowHandled] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get('/admin/inbox')
      .then(({ data }) => setMessages(data.messages))
      .catch(() => setError('Could not load the inbox. Please refresh the page.'))
  }, [])

  async function setHandled(message, handled) {
    try {
      const { data } = await api.patch(`/admin/inbox/${message.id}`, { handled })
      setMessages(data.messages)
    } catch (err) {
      setError(errorMessage(err, 'Could not update the message.'))
    }
  }

  const waiting = messages?.filter((m) => !m.handledAt) ?? []
  const shown = showHandled ? (messages ?? []) : waiting

  return (
    <>
      <h1 className="font-serif text-4xl font-medium">Inbox</h1>
      <p className="mt-1 text-muted">Messages sent from the website’s contact form.</p>

      {error && (
        <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      {messages && (
        <>
          <div className="mt-6 flex items-center justify-between gap-3">
            <p className="text-sm text-muted">
              {waiting.length === 0 ? 'Nothing waiting.' : `${waiting.length} waiting for an answer`}
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={showHandled} onChange={(e) => setShowHandled(e.target.checked)} />
              Show handled
            </label>
          </div>
          <ul className="mt-4 space-y-3">
            {shown.map((m) => (
              <li
                key={m.id}
                className={`rounded-lg border border-line p-5 ${m.handledAt ? 'bg-white/40 text-muted' : 'bg-cream'}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-ink">{m.name}</p>
                  <p className="text-xs text-muted">{formatDate(m.createdAt)}</p>
                </div>
                <p className="mt-1 text-sm">
                  <a
                    href={`mailto:${m.email}?subject=${encodeURIComponent('Your message to Anna Flooring')}`}
                    className="text-copper hover:underline"
                  >
                    {m.email}
                  </a>
                  {m.phone && <span> · {m.phone}</span>}
                </p>
                <p className="mt-3 text-sm whitespace-pre-line text-ink">{m.body}</p>
                <div className="mt-4">
                  {m.handledAt ? (
                    <button type="button" className={plainButton} onClick={() => setHandled(m, false)}>
                      Mark as waiting
                    </button>
                  ) : (
                    <button type="button" className={plainButton} onClick={() => setHandled(m, true)}>
                      Mark handled
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

export default Inbox
