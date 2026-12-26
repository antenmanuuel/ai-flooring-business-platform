// Month calendar math for the installation calendar (OrderCalendar). Dates are yyyy-mm-dd text, worked out in UTC so
// no day shifts with the time zone.

const iso = (d) => d.toISOString().slice(0, 10)

// The days to show for a month ("2026-12"): whole weeks, Sunday first, including the end of the month before and the
// start of the month after.
export function monthGrid(month) {
  const first = new Date(`${month}-01T00:00:00Z`)
  const start = new Date(first)
  start.setUTCDate(1 - first.getUTCDay())
  const last = new Date(first)
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  const end = new Date(last)
  end.setUTCDate(last.getUTCDate() + (6 - last.getUTCDay()))
  const days = []
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) days.push(iso(d))
  return days
}

// The month before or after ("2026-12", +1 -> "2027-01").
export function addMonths(month, amount) {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + amount)
  return iso(d).slice(0, 7)
}

export const monthLabel = (month) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// Orders with an installation date, grouped by that date (canceled ones left out).
export function byInstallDate(orders) {
  const days = {}
  for (const order of orders) {
    if (!order.installDate || order.status === 'canceled') continue
    ;(days[order.installDate] ??= []).push(order)
  }
  return days
}
