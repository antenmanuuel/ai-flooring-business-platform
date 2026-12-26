import { useState } from 'react'
import { orderStatus, todayIso } from '../../requestHelpers'
import { addMonths, byInstallDate, monthGrid, monthLabel } from './calendar'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Installations by day for one month, starting with this month. Each one is a button that opens the order (onOpen).
function OrderCalendar({ orders, onOpen }) {
  const today = todayIso()
  const [month, setMonth] = useState(today.slice(0, 7))
  const days = monthGrid(month)
  const installs = byInstallDate(orders)
  const inMonth = days.filter((day) => day.startsWith(month) && installs[day]).length

  return (
    <section aria-label="Installation calendar" className="rounded-lg border border-line bg-cream p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, -1))}
          className="rounded-md px-3 py-1.5 text-sm hover:bg-sand"
          aria-label="Previous month"
        >
          ←
        </button>
        <div className="text-center">
          <h2 className="font-serif text-xl font-medium">{monthLabel(month)}</h2>
          <p className="text-xs text-muted">
            {inMonth === 0 ? 'No installations' : `${inMonth} ${inMonth === 1 ? 'day' : 'days'} with installations`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, 1))}
          className="rounded-md px-3 py-1.5 text-sm hover:bg-sand"
          aria-label="Next month"
        >
          →
        </button>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-px overflow-hidden rounded-md border border-line bg-line text-xs">
        {WEEKDAYS.map((day) => (
          <div key={day} className="bg-sand/60 px-1 py-1.5 text-center font-medium text-muted">
            {day}
          </div>
        ))}
        {days.map((day) => {
          const other = !day.startsWith(month)
          return (
            <div
              key={day}
              data-testid={`day-${day}`}
              className={`min-h-20 bg-white p-1 sm:min-h-24 ${other ? 'bg-white/50 text-muted/60' : ''}`}
            >
              <p className={`mb-1 text-right ${day === today ? 'font-semibold text-copper' : ''}`}>
                {Number(day.slice(8))}
              </p>
              <ul className="space-y-1">
                {(installs[day] ?? []).map((order) => (
                  <li key={order.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(order.id)}
                      title={`${order.clientName}, ${order.serviceAddress}`}
                      className={`block w-full truncate rounded px-1 py-0.5 text-left hover:ring-1 hover:ring-copper ${orderStatus[order.status].className}`}
                    >
                      O-{order.id} {order.clientName}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

export default OrderCalendar
