import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import api from '../../api/client'
import StatusBadge from '../../components/project/StatusBadge'
import { formatDate, formatDay, invoiceStatus, money } from '../../requestHelpers'

const filters = [
  { value: 'open', label: 'Owed', test: (i) => i.status === 'unpaid' || i.status === 'partial' },
  { value: 'paid', label: 'Paid', test: (i) => i.status === 'paid' },
  { value: 'void', label: 'Void', test: (i) => i.status === 'void' },
  { value: 'all', label: 'All', test: () => true },
]

// Every invoice with what's paid and still owed. Payments are recorded on each invoice's page.
function Bills() {
  const [invoices, setInvoices] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('open')

  useEffect(() => {
    api
      .get('/admin/invoices')
      .then(({ data }) => setInvoices(data.invoices))
      .catch(() => setError('Could not load invoices. Please refresh the page.'))
      .finally(() => setLoading(false))
  }, [])

  const shown = invoices.filter(filters.find((f) => f.value === filter).test)
  const owed = invoices.filter((i) => i.status !== 'void').reduce((sum, i) => sum + Number(i.balance), 0)

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium">Bills</h1>
          <p className="mt-1 text-muted">Invoices are created from orders. Record payments as they come in.</p>
        </div>
        <p className="text-right">
          <span className="block text-sm text-muted">Still owed</span>
          <span className="font-serif text-2xl">{money.format(owed)}</span>
        </p>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setFilter(f.value)}
            className={`rounded-full px-4 py-1.5 text-sm ${filter === f.value ? 'bg-espresso text-white' : 'bg-sand text-ink hover:bg-line'}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-lg border border-line bg-cream">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-sand/60 text-xs tracking-wide text-muted uppercase">
            <tr>
              <th className="px-4 py-3 font-medium">Invoice</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 text-right font-medium">Amount</th>
              <th className="px-4 py-3 text-right font-medium">Paid</th>
              <th className="px-4 py-3 text-right font-medium">Owed</th>
              <th className="px-4 py-3 font-medium">Due</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((invoice) => (
              <tr key={invoice.id} className="border-b border-line last:border-b-0">
                <td className="px-4 py-3">
                  <Link to={`/admin/bills/${invoice.id}`} className="underline-offset-4 hover:text-copper hover:underline">
                    INV-{invoice.id}
                  </Link>
                  <p className="text-xs text-muted">
                    R-{invoice.requestId} · {formatDate(invoice.createdAt)}
                  </p>
                </td>
                <td className="px-4 py-3">{invoice.clientName}</td>
                <td className="px-4 py-3 text-right">{money.format(invoice.amount)}</td>
                <td className="px-4 py-3 text-right">{money.format(invoice.paid)}</td>
                <td className="px-4 py-3 text-right">{money.format(invoice.balance)}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {invoice.dueDate ? formatDay(invoice.dueDate) : '—'}
                  {invoice.overdue && <span className="ml-2 text-xs font-medium text-red-700">Overdue</span>}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={invoiceStatus[invoice.status]} />
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  {loading ? 'Loading invoices...' : 'No invoices here.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default Bills
