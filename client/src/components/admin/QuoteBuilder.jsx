import { useState } from 'react'
import api from '../../api/client'
import { errorMessage, itemKinds, money, todayIso } from '../../requestHelpers'
import { darkButton, plainButton } from '../../pages/admin/clientHelpers'
import { draftFor, emptyLine, lineAmount, toPayload, totals } from './quoteDraft'

const cell = 'w-full rounded-md border bg-white px-2 py-1.5 text-sm focus:ring-2 focus:ring-copper/25 focus:outline-none'
const cellClass = (error) => `${cell} ${error ? 'border-red-400' : 'border-line'}`

// Anna writes (or revises) the quote for a request: editable lines with live totals. On send, the server checks
// every line again and its messages show under the fields. Calls onSent once the quote is saved.
function QuoteBuilder({ request, previousQuote, onSent, onCancel }) {
  const [items, setItems] = useState(() => draftFor(request, previousQuote))
  const [taxRate, setTaxRate] = useState(previousQuote ? String(Number(previousQuote.taxRate)) : '6')
  const [message, setMessage] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [sending, setSending] = useState(false)

  const sums = totals(items, taxRate)
  const errorFor = (index, field) => errors[`items.${index}.${field}`]

  function update(key, field, value) {
    setItems(items.map((item) => (item.key === key ? { ...item, [field]: value } : item)))
  }

  function remove(key) {
    setItems(items.filter((item) => item.key !== key))
    setErrors({}) // line numbers shift; the server reports again on the next send
  }

  async function send(e) {
    e.preventDefault()
    setSending(true)
    setFormError('')
    try {
      await api.post(`/admin/requests/${request.id}/quotes`, toPayload({ items, taxRate, message, validUntil }))
      onSent()
    } catch (err) {
      setErrors(err.response?.data?.fields ?? {})
      setFormError(errorMessage(err, 'Could not send the quote. Please try again.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={send} noValidate className="rounded-lg border border-copper/40 bg-white/80 p-5" aria-label="Quote builder">
      <h3 className="font-serif text-xl font-medium">{previousQuote ? 'Revise the quote' : 'Write the quote'}</h3>
      <p className="mt-1 text-sm text-muted">
        Started from the {previousQuote ? 'last quote' : "client's rooms"}. Fill in the labor and removal prices, and
        adjust anything.
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs tracking-wide text-muted uppercase">
            <tr>
              <th className="pb-2 font-medium">Type</th>
              <th className="pb-2 font-medium">Description</th>
              <th className="pb-2 font-medium">Quantity</th>
              <th className="pb-2 font-medium">Unit</th>
              <th className="pb-2 font-medium">Unit price</th>
              <th className="pb-2 text-right font-medium">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody className="align-top">
            {items.map((item, index) => {
              const amount = lineAmount(item)
              const n = index + 1
              return (
                <tr key={item.key}>
                  <td className="pr-2 pb-2">
                    <select aria-label={`Line ${n} type`} className={cellClass(errorFor(index, 'kind'))} value={item.kind} onChange={(e) => update(item.key, 'kind', e.target.value)}>
                      {itemKinds.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                    {errorFor(index, 'kind') && <p className="mt-1 text-xs text-red-700">{errorFor(index, 'kind')}</p>}
                  </td>
                  <td className="pr-2 pb-2">
                    <input aria-label={`Line ${n} description`} className={cellClass(errorFor(index, 'description'))} value={item.description} onChange={(e) => update(item.key, 'description', e.target.value)} />
                    {errorFor(index, 'description') && <p className="mt-1 text-xs text-red-700">{errorFor(index, 'description')}</p>}
                  </td>
                  <td className="w-24 pr-2 pb-2">
                    <input aria-label={`Line ${n} quantity`} type="number" min="0" step="0.01" className={cellClass(errorFor(index, 'quantity'))} value={item.quantity} onChange={(e) => update(item.key, 'quantity', e.target.value)} />
                    {errorFor(index, 'quantity') && <p className="mt-1 text-xs text-red-700">{errorFor(index, 'quantity')}</p>}
                  </td>
                  <td className="w-24 pr-2 pb-2">
                    <input aria-label={`Line ${n} unit`} className={cellClass(errorFor(index, 'unit'))} value={item.unit} onChange={(e) => update(item.key, 'unit', e.target.value)} />
                    {errorFor(index, 'unit') && <p className="mt-1 text-xs text-red-700">{errorFor(index, 'unit')}</p>}
                  </td>
                  <td className="w-28 pr-2 pb-2">
                    <input aria-label={`Line ${n} unit price`} type="number" min="0" step="0.01" className={cellClass(errorFor(index, 'unitPrice'))} value={item.unitPrice} onChange={(e) => update(item.key, 'unitPrice', e.target.value)} />
                    {errorFor(index, 'unitPrice') && <p className="mt-1 text-xs text-red-700">{errorFor(index, 'unitPrice')}</p>}
                  </td>
                  <td className="w-28 pt-1.5 pb-2 text-right whitespace-nowrap">{amount === null ? '—' : money.format(amount)}</td>
                  <td className="pb-2 pl-2">
                    <button type="button" onClick={() => remove(item.key)} aria-label={`Remove line ${n}`} className="px-1 text-lg leading-none text-muted hover:text-red-700">
                      ×
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {errors.items && <p className="mt-1 text-sm text-red-700">{errors.items}</p>}
      <button type="button" onClick={() => setItems([...items, emptyLine()])} className={`mt-2 ${plainButton}`}>
        + Add line
      </button>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <label className="text-sm font-medium">
          Tax rate (%)
          <input type="number" min="0" max="25" step="0.01" className={`mt-1 ${cellClass(errors.taxRate)}`} value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
          {errors.taxRate && <span className="mt-1 block text-xs text-red-700">{errors.taxRate}</span>}
        </label>
        <label className="text-sm font-medium">
          Valid until (optional)
          <input type="date" min={todayIso()} className={`mt-1 ${cellClass(errors.validUntil)}`} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          {errors.validUntil && <span className="mt-1 block text-xs text-red-700">{errors.validUntil}</span>}
        </label>
        <dl className="text-right text-sm">
          <div className="flex justify-end gap-3">
            <dt className="text-muted">Subtotal</dt>
            <dd>{money.format(sums.subtotal)}</dd>
          </div>
          <div className="flex justify-end gap-3">
            <dt className="text-muted">Tax</dt>
            <dd>{money.format(sums.tax)}</dd>
          </div>
          <div className="flex justify-end gap-3 font-serif text-xl">
            <dt>Total</dt>
            <dd data-testid="quote-total">{money.format(sums.total)}</dd>
          </div>
        </dl>
      </div>

      <label className="mt-4 block text-sm font-medium">
        Message to the client (optional)
        <textarea rows={2} className={`mt-1 ${cellClass(errors.message)}`} value={message} onChange={(e) => setMessage(e.target.value)} />
        {errors.message && <span className="mt-1 block text-xs font-normal text-red-700">{errors.message}</span>}
      </label>

      {formError && (
        <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {formError}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={plainButton}>
          Cancel
        </button>
        <button type="submit" disabled={sending} className={`${darkButton} disabled:opacity-60`}>
          {sending ? 'Sending…' : previousQuote ? 'Send revised quote' : 'Send quote'}
        </button>
      </div>
    </form>
  )
}

export default QuoteBuilder
