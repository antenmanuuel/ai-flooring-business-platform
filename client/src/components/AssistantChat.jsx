import { useEffect, useRef, useState } from 'react'
import ChatAnswer from './ChatAnswer'
import { sendFeedback, streamChat } from './streamChat'

// How many earlier messages are sent along, so follow-up questions make sense.
const HISTORY_LIMIT = 6

// The three assistants share this component:
//   public - visitors, answers from the guides and catalog (every page except /admin)
//   client - a logged-in client, which also sees their own quote requests (replaces public for them)
//   admin  - Anna's assistant in the dashboard, which also sees live requests, clients and products
const VARIANTS = {
  public: {
    endpoint: '/api/assistant/chat',
    button: 'Ask Anna Flooring',
    title: 'Ask Anna Flooring',
    subtitle: 'AI answers from our guides and catalog',
    greeting:
      'Hi! I can answer questions about flooring materials, care, choosing a floor for a room, installation and how quotes work. What would you like to know?',
    suggestions: ['Which floors are best with pets?', 'How do I clean hardwood?', 'How do I get a quote?'],
    placeholder: 'Ask about flooring…',
  },
  client: {
    endpoint: '/api/assistant/client/chat',
    button: 'Ask Anna Flooring',
    title: 'Ask Anna Flooring',
    subtitle: 'AI answers about your projects, our guides and catalog',
    greeting:
      'Hi! I can answer questions about your projects and quote requests, and about flooring care, materials, installation and how quotes work. What would you like to know?',
    suggestions: ["What's the status of my request?", 'What did I ask for in each room?', 'How should I get ready for installation?'],
    placeholder: 'Ask about your projects or flooring…',
  },
  admin: {
    endpoint: '/api/assistant/admin/chat',
    button: 'Assistant',
    title: 'Assistant',
    subtitle: 'AI answers from your live requests, clients and catalog',
    greeting:
      'Hi Anna! Ask me about your requests, clients or products, or have me draft a reply to a client. I can read everything but change nothing.',
    suggestions: ['What needs my attention today?', 'Summarize the newest request', 'Draft a reply to the newest request'],
    placeholder: 'Ask about requests, clients, products…',
  },
}

// A chat button in the corner that opens a panel. Answers come from the AI assistant service (ai/),
// which answers from the guides (and the client's or Anna's live data). Sources aren't shown to readers.
function AssistantChat({ variant = 'public' }) {
  const config = VARIANTS[variant]
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([]) // { role: 'user' | 'assistant', content }
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const endRef = useRef(null)
  const abortRef = useRef(null)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages, open])

  // Stop a reply that's still streaming if the page goes away.
  useEffect(() => () => abortRef.current?.abort(), [])

  // Updates the reply being written (always the last message).
  const updateReply = (change) =>
    setMessages((prev) => [...prev.slice(0, -1), { ...prev[prev.length - 1], ...change(prev[prev.length - 1]) }])

  async function ask(question) {
    const text = question.trim()
    if (!text || busy) return
    const history = messages.slice(-HISTORY_LIMIT).map(({ role, content }) => ({ role, content }))
    setMessages((prev) => [...prev, { role: 'user', content: text }, { role: 'assistant', content: '' }])
    setInput('')
    setError('')
    setBusy(true)
    abortRef.current = new AbortController()
    try {
      await streamChat({
        endpoint: config.endpoint,
        message: text,
        history,
        signal: abortRef.current.signal,
        onToken: (token) => updateReply((reply) => ({ content: reply.content + token })),
        // The answer so far failed a safety check (ai/app/guardrails.py): show the safe text instead.
        onReplace: (text) => updateReply(() => ({ content: text })),
        // The finished answer's id, so it can be rated.
        onDone: ({ id }) => updateReply(() => ({ id })),
      })
    } catch (err) {
      if (err.name === 'AbortError') return
      // Drop the empty reply and show why.
      setMessages((prev) => (prev[prev.length - 1]?.content ? prev : prev.slice(0, -1)))
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    ask(input)
  }

  function handleKeyDown(event) {
    // Enter sends; Shift+Enter starts a new line.
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      ask(input)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-40 rounded-full bg-espresso px-5 py-3 text-sm font-medium text-white shadow-lg shadow-espresso/25 hover:bg-espresso-dark"
      >
        {config.button}
      </button>
    )
  }

  return (
    <section
      aria-label={config.title}
      className="fixed right-4 bottom-4 z-40 flex h-[min(36rem,calc(100vh-2rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-line bg-cream shadow-xl shadow-espresso/20"
    >
      <header className="flex items-center justify-between border-b border-line bg-sand/60 px-4 py-3">
        <div>
          <h2 className="font-serif text-lg font-medium">{config.title}</h2>
          <p className="text-xs text-muted">{config.subtitle}</p>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close chat" className="rounded-md px-2 py-1 text-xl leading-none text-muted hover:text-ink">
          ×
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm" aria-live="polite">
        <p className="rounded-lg bg-white px-3 py-2">{config.greeting}</p>
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {config.suggestions.map((s) => (
              <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-line bg-white px-3 py-1 text-xs hover:border-copper hover:text-copper">
                {s}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <p key={i} className="ml-8 rounded-lg bg-espresso px-3 py-2 whitespace-pre-wrap text-white">
              {m.content}
            </p>
          ) : (
            <div key={i} className="mr-4 rounded-lg bg-white px-3 py-2">
              {m.content ? (
                <ChatAnswer text={m.content} />
              ) : (
                busy && i === messages.length - 1 && <p className="text-muted">Thinking…</p>
              )}
              {m.id && m.content && <Feedback answerId={m.id} />}
            </div>
          ),
        )}
        {error && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
            {error}
          </p>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2 border-t border-line bg-white p-3">
        <label htmlFor="assistant-question" className="sr-only">
          Your question
        </label>
        <textarea
          id="assistant-question"
          rows={1}
          maxLength={1000}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={config.placeholder}
          className="flex-1 resize-none rounded-md border border-line px-3 py-2 text-sm focus:border-copper focus:ring-2 focus:ring-copper/25 focus:outline-none"
        />
        <button type="submit" disabled={busy || !input.trim()} className="rounded-md bg-espresso px-4 text-sm font-medium text-white hover:bg-espresso-dark disabled:opacity-50">
          Send
        </button>
      </form>
    </section>
  )
}

function ThumbIcon({ down = false }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={`h-3.5 w-3.5 ${down ? 'rotate-180' : ''}`}>
      <path d="M2 9.5A1.5 1.5 0 0 1 3.5 8h1A1.5 1.5 0 0 1 6 9.5v7A1.5 1.5 0 0 1 4.5 18h-1A1.5 1.5 0 0 1 2 16.5v-7Zm5.5 7.08V9.3c0-.4.12-.78.34-1.1l3.4-5.07A1.6 1.6 0 0 1 14.1 4l-.62 3H16a2 2 0 0 1 1.96 2.4l-1.2 6A2 2 0 0 1 14.8 17H8.92a1.5 1.5 0 0 1-1.42-.42Z" />
    </svg>
  )
}

// "Was this helpful?" under a finished answer. Ratings are logged with the question (ai/app/telemetry.py) so
// weak answers and missing topics show up in the assistant's report.
function Feedback({ answerId }) {
  const [rating, setRating] = useState(null)
  const [failed, setFailed] = useState(false)

  async function rate(value) {
    setRating(value)
    setFailed(false)
    try {
      await sendFeedback(answerId, value)
    } catch {
      setRating(null)
      setFailed(true)
    }
  }

  const button = (value, label) => (
    <button
      type="button"
      onClick={() => rate(value)}
      aria-label={label}
      aria-pressed={rating === value}
      className={`rounded-md p-1 hover:bg-sand hover:text-copper ${rating === value ? 'text-copper' : ''}`}
    >
      <ThumbIcon down={value === 'down'} />
    </button>
  )

  return (
    <div className="mt-2 flex items-center gap-1 text-xs text-muted">
      {rating ? (
        <span role="status">Thanks for the feedback.</span>
      ) : (
        <span>{failed ? "Couldn't send that. Try again?" : 'Was this helpful?'}</span>
      )}
      {button('up', 'Helpful')}
      {button('down', 'Not helpful')}
    </div>
  )
}

export default AssistantChat
