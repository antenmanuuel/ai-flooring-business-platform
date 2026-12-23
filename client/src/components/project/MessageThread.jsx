import { useState } from 'react'
import { errorMessage, formatDate } from '../../requestHelpers'

// Messages between the client and Anna about one project, oldest first, with a box to write a new one.
// viewer: 'client' or 'admin' (whose messages show on the right). onSend(body) saves it and returns the new thread.
function MessageThread({ messages, viewer, otherName, onSend }) {
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function send(e) {
    e.preventDefault()
    if (!body.trim()) {
      setError('Write a message first.')
      return
    }
    setSending(true)
    setError('')
    try {
      await onSend(body.trim())
      setBody('')
    } catch (err) {
      setError(errorMessage(err, 'Could not send the message.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="mt-10 print:hidden" aria-label="Messages">
      <h2 className="font-serif text-2xl font-medium">Messages</h2>
      {messages.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No messages yet. Questions about this project? Write to {otherName} here.</p>
      ) : (
        <ol className="mt-4 space-y-3">
          {messages.map((m) => {
            const mine = m.author === viewer
            return (
              <li key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] rounded-lg px-4 py-2.5 text-sm ${mine ? 'bg-espresso text-white' : 'border border-line bg-white'}`}
                >
                  <p className="whitespace-pre-line">{m.body}</p>
                  <p className={`mt-1 text-xs ${mine ? 'text-white/70' : 'text-muted'}`}>
                    {mine ? 'You' : otherName} · {formatDate(m.createdAt)}
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      <form onSubmit={send} className="mt-4" noValidate>
        <label className="block text-sm font-medium">
          New message
          <textarea
            rows={3}
            maxLength={4000}
            value={body}
            onChange={(e) => {
              setBody(e.target.value)
              setError('')
            }}
            className="mt-1.5 block w-full rounded-md border border-line bg-white px-3.5 py-2.5 text-sm focus:border-copper focus:ring-2 focus:ring-copper/25 focus:outline-none"
          />
        </label>
        {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={sending}
          className="mt-3 rounded-md bg-espresso px-4 py-2 text-sm font-medium text-white hover:bg-espresso-dark disabled:opacity-60"
        >
          {sending ? 'Sending…' : 'Send message'}
        </button>
      </form>
    </section>
  )
}

export default MessageThread
