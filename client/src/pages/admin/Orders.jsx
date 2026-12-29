import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import api from '../../api/client'
import OrderCalendar from '../../components/admin/OrderCalendar'
import StatusBadge from '../../components/project/StatusBadge'
import { errorMessage, formatDay, money, orderStatus } from '../../requestHelpers'
import { darkButton, plainButton } from './clientHelpers'

const input = 'mt-1 block w-full rounded-md border border-line bg-white px-3 py-2 text-sm'

// Orders are created when clients accept quotes. Anna schedules the installation (the client is emailed the date),
// tracks progress, keeps notes, and bills each order from here.
function Orders() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState(null)
  const [view, setView] = useState('list')

  useEffect(() => {
    api
      .get('/admin/orders')
      .then(({ data }) => setOrders(data.orders))
      .catch(() => setError('Could not load orders. Please refresh the page.'))
      .finally(() => setLoading(false))
  }, [])

  const replace = (order) => setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)))

  // From the calendar: back to the list with that order open.
  function openFromCalendar(id) {
    setView('list')
    setOpenId(id)
    requestAnimationFrame(() => document.getElementById(`order-${id}`)?.scrollIntoView?.({ block: 'center' }))
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-4xl font-medium">Orders</h1>
        <div className="flex rounded-md border border-line bg-white p-0.5 text-sm" role="group" aria-label="View">
          {['list', 'calendar'].map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`rounded px-3 py-1.5 capitalize ${view === v ? 'bg-sand font-medium' : 'text-muted hover:text-ink'}`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-muted">Accepted quotes become orders. Open ones come first, soonest installation first.</p>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {loading && <p className="mt-6 text-muted">Loading orders...</p>}
      {!loading && !error && orders.length === 0 && (
        <p className="mt-6 rounded-lg border border-line bg-cream px-6 py-10 text-center text-muted">
          No orders yet. One is created when a client accepts a quote.
        </p>
      )}

      {view === 'calendar' && !loading && (
        <div className="mt-6">
          <OrderCalendar orders={orders} onOpen={openFromCalendar} />
        </div>
      )}

      <div className={`mt-6 space-y-3 ${view === 'calendar' ? 'hidden' : ''}`}>
        {orders.map((order) => (
          <article key={order.id} id={`order-${order.id}`} className="rounded-lg border border-line bg-cream" aria-label={`Order O-${order.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-serif text-lg font-medium">O-{order.id}</h2>
                  <StatusBadge status={orderStatus[order.status]} />
                </div>
                <p className="mt-1 text-sm text-muted">
                  <Link to={`/admin/requests/${order.requestId}`} className="hover:text-copper hover:underline">
                    R-{order.requestId}
                  </Link>{' '}
                  · {order.clientName} · {order.serviceAddress} · {money.format(order.total)}
                </p>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <span>{order.installDate ? formatDay(order.installDate) : 'Not scheduled'}</span>
                {order.invoiceId && (
                  <Link to={`/admin/bills/${order.invoiceId}`} className="underline underline-offset-4 hover:text-copper">
                    INV-{order.invoiceId}
                  </Link>
                )}
                <button type="button" onClick={() => setOpenId(openId === order.id ? null : order.id)} className={plainButton}>
                  {openId === order.id ? 'Close' : 'Manage'}
                </button>
              </div>
            </div>
            {openId === order.id && <OrderEditor order={order} onSaved={replace} />}
          </article>
        ))}
      </div>
    </>
  )
}

// Scheduling, status and notes for one order, plus creating its invoice.
function OrderEditor({ order, onSaved }) {
  const [form, setForm] = useState({ status: order.status, installDate: order.installDate ?? '', notes: order.notes ?? '' })
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState({ text: '', ok: true })
  const [dueDate, setDueDate] = useState('')
  // While a save or invoice request is on its way, so a double click can't send it twice.
  const [busy, setBusy] = useState(false)

  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value })

  async function save(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setErrors({})
    // Only what changed is sent, so picking a date on its own schedules the order.
    const changes = {}
    if (form.status !== order.status) changes.status = form.status
    if (form.installDate !== (order.installDate ?? '')) changes.installDate = form.installDate
    if (form.notes !== (order.notes ?? '')) changes.notes = form.notes
    try {
      const { data } = await api.patch(`/admin/orders/${order.id}`, changes)
      onSaved(data.order)
      setForm({ status: data.order.status, installDate: data.order.installDate ?? '', notes: data.order.notes ?? '' })
      const emailed = changes.installDate && data.order.installDate && !['completed', 'canceled'].includes(data.order.status)
      setMessage({ text: emailed ? 'Saved. The client has been emailed their installation date.' : 'Saved.', ok: true })
    } catch (err) {
      setErrors(err.response?.data?.fields ?? {})
      setMessage({ text: errorMessage(err, 'Could not save the order.'), ok: false })
    } finally {
      setBusy(false)
    }
  }

  async function createInvoice() {
    if (busy) return
    setBusy(true)
    try {
      const { data } = await api.post(`/admin/orders/${order.id}/invoice`, { dueDate })
      onSaved({ ...order, invoiceId: data.id })
      setMessage({ text: `Invoice INV-${data.id} created and emailed to the client.`, ok: true })
    } catch (err) {
      setMessage({ text: errorMessage(err, 'Could not create the invoice.'), ok: false })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border-t border-line px-5 py-4">
      <form onSubmit={save} noValidate className="grid gap-4 sm:grid-cols-3">
        <label className="text-sm font-medium">
          Installation date
          <input type="date" value={form.installDate} onChange={set('installDate')} className={input} />
          {errors.installDate && <span className="mt-1 block text-xs text-red-700">{errors.installDate}</span>}
        </label>
        <label className="text-sm font-medium">
          Status
          <select value={form.status} onChange={set('status')} className={input}>
            {Object.entries(orderStatus).map(([value, s]) => (
              <option key={value} value={value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium sm:row-span-2">
          Notes (only you see these)
          <textarea rows={4} value={form.notes} onChange={set('notes')} className={input} />
        </label>
        <div className="flex items-end sm:col-span-2">
          <button type="submit" disabled={busy} className={`${darkButton} disabled:opacity-60`}>
            Save order
          </button>
        </div>
      </form>

      {!order.invoiceId && order.status !== 'canceled' && (
        <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-4">
          <label className="text-sm font-medium">
            Invoice due date (optional)
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={input} />
          </label>
          <button type="button" disabled={busy} onClick={createInvoice} className={`${plainButton} disabled:opacity-60`}>
            Create invoice for {money.format(order.total)}
          </button>
        </div>
      )}

      {message.text && (
        <p role={message.ok ? 'status' : 'alert'} className={`mt-4 text-sm ${message.ok ? 'text-green-800' : 'text-red-700'}`}>
          {message.text}
        </p>
      )}
    </div>
  )
}

export default Orders
