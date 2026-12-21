import { useEffect, useState } from 'react'
import api from '../../api/client'
import { formatDay, money, orderStatus } from '../../requestHelpers'

const RANGES = [3, 6, 12, 24]

const monthName = (key) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })

function Stat({ label, value, note }) {
  return (
    <div className="rounded-lg border border-line bg-cream p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 font-serif text-2xl">{value}</dd>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  )
}

// Anna's Reports page (GET /api/admin/reports?months=N): headline numbers, money and requests by month, the
// most-requested products and where orders stand. The monthly table doubles as the chart: each row's bar shows the
// money received that month (one series, so no legend; hover a bar for its value).
function Reports() {
  const [months, setMonths] = useState(12)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get(`/admin/reports?months=${months}`)
      .then(({ data }) => {
        setReport(data)
        setError('')
      })
      .catch(() => setError('Could not load the reports. Please refresh the page.'))
  }, [months])

  const t = report?.totals
  const maxReceived = report ? Math.max(...report.monthly.map((m) => Number(m.received)), 0) : 0

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium">Reports</h1>
          {report && (
            <p className="mt-1 text-muted">
              {formatDay(report.from)} to {formatDay(report.to)}
            </p>
          )}
        </div>
        <div className="flex gap-2" role="group" aria-label="Time range">
          {RANGES.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setMonths(n)}
              aria-pressed={months === n}
              className={`rounded-full px-4 py-1.5 text-sm ${months === n ? 'bg-espresso text-white' : 'bg-sand text-ink hover:bg-line'}`}
            >
              {n} months
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {!report && !error && <p className="mt-6 text-muted">Loading reports...</p>}

      {report && (
        <>
          <dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Quote requests" value={t.requests} note={`${t.quotesSent} quoted`} />
            <Stat
              label="Acceptance rate"
              value={t.acceptanceRate === null ? '—' : `${t.acceptanceRate}%`}
              note={`${t.accepted} accepted, ${t.declined} declined`}
            />
            <Stat label="Received" value={money.format(t.received)} note={`${money.format(t.invoiced)} billed`} />
            <Stat
              label="Still owed"
              value={money.format(t.outstanding)}
              note={t.averageAcceptedQuote ? `Average accepted quote ${money.format(t.averageAcceptedQuote)}` : 'On all open invoices'}
            />
          </dl>

          <h2 className="mt-10 font-serif text-2xl font-medium">By month</h2>
          <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-cream">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-sand/60 text-xs tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">Month</th>
                  <th className="px-4 py-3 text-right font-medium">Requests</th>
                  <th className="px-4 py-3 text-right font-medium">Billed</th>
                  <th className="px-4 py-3 text-right font-medium">Received</th>
                  <th className="w-1/3 px-4 py-3 font-medium">
                    <span className="sr-only">Received, as a bar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.monthly.map((m) => {
                  const share = maxReceived > 0 ? (Number(m.received) / maxReceived) * 100 : 0
                  return (
                    <tr key={m.month} className="border-b border-line/60 last:border-b-0">
                      <td className="px-4 py-2 whitespace-nowrap">{monthName(m.month)}</td>
                      <td className="px-4 py-2 text-right">{m.requests}</td>
                      <td className="px-4 py-2 text-right">{money.format(m.invoiced)}</td>
                      <td className="px-4 py-2 text-right">{money.format(m.received)}</td>
                      <td className="px-4 py-2">
                        {/* The hit area is the whole cell, bigger than the bar; the bar's end is rounded. */}
                        <div className="py-1" title={`${monthName(m.month)}: ${money.format(m.received)} received`}>
                          <div
                            className="h-2 rounded-r bg-copper"
                            style={{ width: `${share}%`, minWidth: Number(m.received) > 0 ? 4 : 0 }}
                            aria-hidden="true"
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-10 grid gap-8 lg:grid-cols-2">
            <section>
              <h2 className="font-serif text-2xl font-medium">Most requested products</h2>
              {report.topProducts.length === 0 ? (
                <p className="mt-3 text-muted">No requests in this period.</p>
              ) : (
                <table className="mt-3 w-full text-left text-sm">
                  <thead className="border-b border-line text-xs tracking-wide text-muted uppercase">
                    <tr>
                      <th className="py-2 font-medium">Product</th>
                      <th className="py-2 text-right font-medium">Rooms</th>
                      <th className="py-2 text-right font-medium">Area</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.topProducts.map((p) => (
                      <tr key={p.name} className="border-b border-line/60">
                        <td className="py-2">{p.name}</td>
                        <td className="py-2 text-right">{p.rooms}</td>
                        <td className="py-2 text-right">{Number(p.area).toLocaleString('en-US')} sq ft</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section>
              <h2 className="font-serif text-2xl font-medium">Orders right now</h2>
              <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Object.entries(report.ordersByStatus).map(([status, count]) => (
                  <div key={status} className="rounded-lg border border-line bg-cream px-4 py-3">
                    <dt className="text-xs text-muted">{orderStatus[status].label}</dt>
                    <dd className="font-serif text-xl">{count}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </>
      )}
    </>
  )
}

export default Reports
