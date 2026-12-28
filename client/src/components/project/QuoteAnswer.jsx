import { useState } from 'react'
import api from '../../api/client'
import { errorMessage, isExpired, money } from '../../requestHelpers'

const button = 'rounded-md px-4 py-2.5 text-sm font-medium'

// The client's answer to the quote waiting for them: accept, ask for changes (with a message), or decline (with an
// optional reason). The answer names the quote shown, so it can't land on a newer one Anna sent meanwhile. An
// expired quote can't be accepted. Anna is emailed. Calls onAnswered afterwards.
function QuoteAnswer({ requestId, quote, onAnswered }) {
  const expired = isExpired(quote)
  const [mode, setMode] = useState(null) // 'counter' | 'decline' while writing a message
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Switching between asking for changes and declining starts a fresh message, so one isn't sent as the other.
  function choose(next) {
    if (next !== mode) setMessage('')
    setMode(next)
    setError('')
  }

  async function send(action) {
    if (action === 'accept' && !window.confirm(`Accept this quote for ${money.format(quote.total)}?`)) return
    setBusy(true)
    setError('')
    try {
      await api.post(`/client/requests/${requestId}/answer`, {
        quoteId: quote.id,
        action,
        message: action === 'accept' ? '' : message,
      })
      onAnswered(action)
    } catch (err) {
      setError(err.response?.data?.fields?.message || errorMessage(err, 'Could not send your answer. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-copper/40 bg-white/80 p-5">
      <p className="font-medium">
        {expired ? 'This quote has expired. Ask Anna for an updated one, or decline it.' : 'What would you like to do?'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {!expired && (
          <button type="button" disabled={busy} onClick={() => send('accept')} className={`${button} bg-espresso text-white hover:bg-espresso-dark disabled:opacity-60`}>
            Accept quote
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => choose('counter')} className={`${button} border border-line bg-white hover:border-ink/30 disabled:opacity-60`}>
          {expired ? 'Ask for an updated quote' : 'Ask for changes'}
        </button>
        <button type="button" disabled={busy} onClick={() => choose('decline')} className={`${button} border border-red-300 bg-white text-red-700 hover:border-red-500 disabled:opacity-60`}>
          Decline
        </button>
      </div>

      {mode && (
        <div className="mt-4">
          <label className="block text-sm font-medium">
            {mode === 'counter' ? 'What would you like changed?' : 'Reason (optional)'}
            <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1 block w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />
          </label>
          <button type="button" disabled={busy} onClick={() => send(mode)} className={`mt-3 ${button} border border-line bg-white hover:border-ink/30 disabled:opacity-60`}>
            {busy ? 'Sending…' : mode === 'counter' ? 'Send to Anna' : 'Decline the quote'}
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  )
}

export default QuoteAnswer
