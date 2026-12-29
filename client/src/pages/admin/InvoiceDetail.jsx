import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import api from '../../api/client'
import InvoicePrint from '../../components/project/InvoicePrint'
import PrintButton from '../../components/project/PrintButton'
import StatusBadge from '../../components/project/StatusBadge'
import {
  errorMessage,
  formatDate,
  formatDay,
  invoiceStatus,
  money,
  paymentMethodLabel,
  paymentMethods,
  todayIso,
} from '../../requestHelpers'
import { darkButton, fullName, redButton } from './clientHelpers'

const input = 'mt-1 block w-full rounded-md border bg-white px-3 py-2 text-sm'
const inputClass = (error) => `${input} ${error ? 'border-red-400' : 'border-line'}`

// One invoice: its payments, recording a new one, removing a mistake, and voiding it.
function InvoiceDetail() {
  const { id } = useParams()
  const [invoice, setInvoice] = useState(null)
  // The project it bills, for the printed invoice: the accepted quote's lines and the client's address.
  const [project, setProject] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get(`/admin/invoices/${id}`)
      .then(({ data }) => {
        setInvoice(data.invoice)
        return api
          .get(`/admin/requests/${data.invoice.requestId}`)
          .then((res) => setProject(res.data?.request ? res.data : null))
      })
      .catch((err) => {
        if (!err.config?.url?.startsWith('/admin/requests')) {
          setError(err.response?.status === 404 ? 'Invoice not found.' : 'Could not load this invoice.')
        }
      })
  }, [id])

  async function removePayment(payment) {
    if (!window.confirm(`Remove the ${money.format(payment.amount)} payment from ${formatDay(payment.paidOn)}?`)) return
    try {
      const { data } = await api.delete(`/admin/invoices/${id}/payments/${payment.id}`)
      setInvoice(data.invoice)
    } catch (err) {
      setError(errorMessage(err, 'Could not remove the payment.'))
    }
  }

  async function voidInvoice() {
    if (!window.confirm(`Void INV-${id}? A new invoice can then be created from the order.`)) return
    try {
      const { data } = await api.post(`/admin/invoices/${id}/void`)
      setInvoice(data.invoice)
    } catch (err) {
      setError(errorMessage(err, 'Could not void the invoice.'))
    }
  }

  if (!invoice) {
    return error ? (
      <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        {error}
      </p>
    ) : (
      <p className="text-muted">Loading invoice...</p>
    )
  }

  const open = invoice.status !== 'void'

  return (
    <>
      <Link to="/admin/bills" className="text-sm text-muted hover:text-copper">
        ← Bills
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="font-serif text-4xl font-medium">INV-{invoice.id}</h1>
        <StatusBadge status={invoiceStatus[invoice.status]} />
        {invoice.overdue && <span className="text-sm font-medium text-red-700">Overdue</span>}
        {open && (
          <span className="ml-auto">
            <PrintButton
              label="Print invoice"
              title="Invoice"
              number={`INV-${invoice.id}`}
              date={formatDate(invoice.createdAt)}
              recipient={
                project
                  ? {
                      name: fullName(project.request.client),
                      lines: [
                        `Project address: ${project.request.serviceAddress}`,
                        project.request.client.email,
                        project.request.client.phone,
                      ],
                    }
                  : { name: invoice.clientName, lines: [] }
              }
            >
              <InvoicePrint invoice={invoice} quote={project?.quotes.find((q) => q.status === 'accepted')} />
            </PrintButton>
          </span>
        )}
      </div>
      <p className="mt-1 text-muted">
        {invoice.clientName} ·{' '}
        <Link to={`/admin/requests/${invoice.requestId}`} className="hover:text-copper hover:underline">
          R-{invoice.requestId}
        </Link>{' '}
        · Order O-{invoice.orderId}
        {invoice.dueDate && ` · Due ${formatDay(invoice.dueDate)}`}
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <dl className="mt-6 grid gap-4 sm:grid-cols-3">
        {[
          ['Amount', invoice.amount],
          ['Paid', invoice.paid],
          ['Still owed', invoice.balance],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line bg-cream p-4">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="mt-1 font-serif text-2xl">{money.format(value)}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-8 font-serif text-2xl font-medium">Payments</h2>
      {invoice.payments.length === 0 ? (
        <p className="mt-3 text-muted">No payments recorded yet.</p>
      ) : (
        <table className="mt-3 w-full text-left text-sm">
          <thead className="border-b border-line text-xs tracking-wide text-muted uppercase">
            <tr>
              <th className="py-2 font-medium">Date</th>
              <th className="py-2 font-medium">Method</th>
              <th className="py-2 font-medium">Note</th>
              <th className="py-2 text-right font-medium">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {invoice.payments.map((p) => (
              <tr key={p.id} className="border-b border-line/60">
                <td className="py-2">{formatDay(p.paidOn)}</td>
                <td className="py-2">{paymentMethodLabel[p.method]}</td>
                <td className="py-2 text-muted">{p.note}</td>
                <td className="py-2 text-right">{money.format(p.amount)}</td>
                <td className="py-2 pl-3 text-right">
                  {open && (
                    <button type="button" onClick={() => removePayment(p)} className="text-xs text-red-700 hover:underline">
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {open && Number(invoice.balance) > 0 && (
        // Keyed on the balance, so the amount starts at what's owed again after a payment is added or removed.
        <PaymentForm key={invoice.balance} invoice={invoice} onRecorded={setInvoice} />
      )}

      {open && Number(invoice.paid) === 0 && (
        <button type="button" onClick={voidInvoice} className={`mt-8 ${redButton}`}>
          Void invoice
        </button>
      )}
    </>
  )
}

// Recording money received: amount (the balance by default), how, when, and an optional note.
function PaymentForm({ invoice, onRecorded }) {
  const [form, setForm] = useState({ amount: String(invoice.balance), method: 'check', paidOn: todayIso(), note: '' })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    if (saving) return // a double click must not record the payment twice
    setSaving(true)
    setErrors({})
    setFormError('')
    try {
      const { data } = await api.post(`/admin/invoices/${invoice.id}/payments`, form)
      onRecorded(data.invoice)
    } catch (err) {
      setErrors(err.response?.data?.fields ?? {})
      setFormError(errorMessage(err, 'Could not record the payment.'))
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-6 rounded-lg border border-line bg-cream p-5" aria-label="Record a payment">
      <h3 className="font-serif text-lg font-medium">Record a payment</h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-4">
        <label className="text-sm font-medium">
          Amount ($)
          <input type="number" min="0" step="0.01" value={form.amount} onChange={set('amount')} className={inputClass(errors.amount)} />
          {errors.amount && <span className="mt-1 block text-xs text-red-700">{errors.amount}</span>}
        </label>
        <label className="text-sm font-medium">
          Method
          <select value={form.method} onChange={set('method')} className={inputClass(errors.method)}>
            {paymentMethods.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Paid on
          <input type="date" max={todayIso()} value={form.paidOn} onChange={set('paidOn')} className={inputClass(errors.paidOn)} />
          {errors.paidOn && <span className="mt-1 block text-xs text-red-700">{errors.paidOn}</span>}
        </label>
        <label className="text-sm font-medium">
          Note (optional)
          <input value={form.note} onChange={set('note')} placeholder="Check #1042" className={inputClass(errors.note)} />
        </label>
      </div>
      {formError && <p role="alert" className="mt-3 text-sm text-red-700">{formError}</p>}
      <button type="submit" disabled={saving} className={`mt-4 ${darkButton} disabled:opacity-60`}>
        {saving ? 'Recording…' : 'Record payment'}
      </button>
    </form>
  )
}

export default InvoiceDetail
