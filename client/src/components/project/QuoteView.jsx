import { formatDate, formatDay, isExpired, money, quoteStatus } from '../../requestHelpers'
import StatusBadge from './StatusBadge'

// One quote: its lines, totals, Anna's message, and the client's answer. Shared by Anna's request page and the
// client's project page (`client` switches to the client's wording).
function QuoteView({ quote, client = false }) {
  return (
    <article className="rounded-lg border border-line bg-white/70 p-5" aria-label={`Quote version ${quote.version}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-lg font-medium">
          Quote {quote.version > 1 ? `v${quote.version}` : ''}
          <span className="ml-2 font-sans text-sm text-muted">sent {formatDate(quote.createdAt)}</span>
        </h3>
        <StatusBadge status={quoteStatus[quote.status]} client={client} />
      </div>

      {quote.message && <p className="mt-3 text-sm">“{quote.message}”</p>}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs tracking-wide text-muted uppercase">
            <tr>
              <th className="py-2 pr-4 font-medium">Item</th>
              <th className="py-2 pr-4 text-right font-medium">Quantity</th>
              <th className="py-2 pr-4 text-right font-medium">Price</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((item, i) => (
              <tr key={i} className="border-b border-line/60 last:border-b-0">
                <td className="py-2 pr-4">{item.description}</td>
                <td className="py-2 pr-4 text-right whitespace-nowrap">
                  {Number(item.quantity).toLocaleString('en-US')} {item.unit}
                </td>
                <td className="py-2 pr-4 text-right whitespace-nowrap">
                  {money.format(item.unitPrice)}/{item.unit}
                </td>
                <td className="py-2 text-right whitespace-nowrap">{money.format(item.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="text-right">
            <tr>
              <td colSpan={3} className="pt-3 pr-4 text-muted">Subtotal</td>
              <td className="pt-3">{money.format(quote.subtotal)}</td>
            </tr>
            {Number(quote.taxRate) > 0 && (
              <tr>
                <td colSpan={3} className="pr-4 text-muted">Tax ({Number(quote.taxRate)}%)</td>
                <td>{money.format(quote.tax)}</td>
              </tr>
            )}
            <tr className="font-serif text-lg">
              <td colSpan={3} className="pt-1 pr-4">Total</td>
              <td className="pt-1">{money.format(quote.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {quote.validUntil && quote.status === 'sent' && (
        <p className={`mt-3 text-xs ${isExpired(quote) ? 'font-medium text-red-700' : 'text-muted'}`}>
          {isExpired(quote) ? `Expired on ${formatDay(quote.validUntil)}.` : `Valid until ${formatDay(quote.validUntil)}.`}
        </p>
      )}
      {quote.responseMessage && (
        <p className="mt-3 rounded-md bg-sand/50 px-3 py-2 text-sm">
          <span className="text-muted">{client ? 'You wrote' : 'The client wrote'}: </span>“{quote.responseMessage}”
        </p>
      )}
    </article>
  )
}

export default QuoteView
