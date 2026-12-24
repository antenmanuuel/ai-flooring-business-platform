import { formatDay, money, paymentMethodLabel } from '../../requestHelpers'

// The body of a printed invoice: what it's for, the payments so far, and what's left to pay.
function InvoicePrint({ invoice, quote }) {
  return (
    <>
      <p className="text-sm">
        Project R-{invoice.requestId} · Due {invoice.dueDate ? formatDay(invoice.dueDate) : 'on completion'}
      </p>
      {quote && (
        <table className="mt-4 w-full text-left text-sm">
          <thead className="border-b border-ink/20 text-xs text-muted uppercase">
            <tr>
              <th className="py-2 font-medium">Item</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((item, i) => (
              <tr key={i} className="border-b border-ink/10">
                <td className="py-1.5">
                  {item.description} ({Number(item.quantity).toLocaleString('en-US')} {item.unit})
                </td>
                <td className="py-1.5 text-right">{money.format(item.amount)}</td>
              </tr>
            ))}
            {Number(quote.tax) > 0 && (
              <tr>
                <td className="py-1.5">Tax ({Number(quote.taxRate)}%)</td>
                <td className="py-1.5 text-right">{money.format(quote.tax)}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      <dl className="mt-6 ml-auto w-64 space-y-1 text-sm">
        <div className="flex justify-between">
          <dt>Invoice total</dt>
          <dd>{money.format(invoice.amount)}</dd>
        </div>
        {invoice.payments.map((p) => (
          <div key={p.id} className="flex justify-between text-muted">
            <dt>
              Paid {formatDay(p.paidOn)} ({paymentMethodLabel[p.method]})
            </dt>
            <dd>−{money.format(p.amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-ink/20 pt-1 font-medium">
          <dt>Balance due</dt>
          <dd>{money.format(invoice.balance)}</dd>
        </div>
      </dl>
    </>
  )
}

export default InvoicePrint
