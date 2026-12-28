// Shared by every page that shows quote requests (admin and client).

// How each request status is shown to Anna.
export const requestStatus = {
  pending: { label: 'New', className: 'bg-copper/10 text-copper' },
  quoted: { label: 'Quoted', className: 'bg-sand text-ink' },
  countered: { label: 'Countered', className: 'bg-copper/10 text-copper' },
  accepted: { label: 'Accepted', className: 'bg-sand text-ink' },
  rejected: { label: 'Rejected', className: 'bg-red-50 text-red-700' },
  canceled: { label: 'Canceled', className: 'bg-line/60 text-muted' },
}

// How each request status is shown to the client.
export const clientRequestStatus = {
  pending: { label: 'Under review', className: 'bg-copper/10 text-copper' },
  quoted: { label: 'Quote ready', className: 'bg-sand text-ink' },
  countered: { label: 'Waiting for Anna', className: 'bg-copper/10 text-copper' },
  accepted: { label: 'Accepted', className: 'bg-sand text-ink' },
  rejected: { label: 'Declined', className: 'bg-red-50 text-red-700' },
  canceled: { label: 'Canceled', className: 'bg-line/60 text-muted' },
}

export const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

// A date and time from the database (e.g. when the request was sent), shown as "Nov 20, 2026".
export const formatDate = (value) =>
  new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

// A date-only value like "2027-01-15" (e.g. the preferred date), shown without shifting a day by time zone.
export const formatDay = (value) =>
  new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

// A quote's status, for Anna and the client.
export const quoteStatus = {
  sent: { label: 'Waiting for the client', clientLabel: 'Waiting for your answer', className: 'bg-copper/10 text-copper' },
  accepted: { label: 'Accepted', clientLabel: 'Accepted', className: 'bg-green-50 text-green-800' },
  declined: { label: 'Declined', clientLabel: 'Declined', className: 'bg-red-50 text-red-700' },
  countered: { label: 'Changes requested', clientLabel: 'You asked for changes', className: 'bg-copper/10 text-copper' },
  replaced: { label: 'Replaced', clientLabel: 'Replaced by a newer quote', className: 'bg-line/60 text-muted' },
  withdrawn: { label: 'Withdrawn', clientLabel: 'Withdrawn', className: 'bg-line/60 text-muted' },
}

// An order's status (the job after a quote is accepted).
export const orderStatus = {
  unscheduled: { label: 'Not scheduled', clientLabel: 'Being scheduled', className: 'bg-copper/10 text-copper' },
  scheduled: { label: 'Scheduled', clientLabel: 'Scheduled', className: 'bg-sand text-ink' },
  in_progress: { label: 'In progress', clientLabel: 'In progress', className: 'bg-sand text-ink' },
  completed: { label: 'Completed', clientLabel: 'Completed', className: 'bg-green-50 text-green-800' },
  canceled: { label: 'Canceled', clientLabel: 'Canceled', className: 'bg-line/60 text-muted' },
}

// An invoice's status, worked out by the server from its payments.
export const invoiceStatus = {
  unpaid: { label: 'Unpaid', className: 'bg-copper/10 text-copper' },
  partial: { label: 'Partly paid', className: 'bg-sand text-ink' },
  paid: { label: 'Paid', className: 'bg-green-50 text-green-800' },
  void: { label: 'Void', className: 'bg-line/60 text-muted' },
}

export const paymentMethods = [
  { value: 'cash', label: 'Cash' },
  { value: 'check', label: 'Check' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
]
export const paymentMethodLabel = Object.fromEntries(paymentMethods.map((m) => [m.value, m.label]))

export const itemKinds = [
  { value: 'material', label: 'Material' },
  { value: 'labor', label: 'Labor' },
  { value: 'removal', label: 'Removal' },
  { value: 'other', label: 'Other' },
]

// Today as yyyy-mm-dd in the browser's time zone (date inputs and their min/max).
// A quote past its "valid until" date can't be accepted (the client can still ask for changes or decline it).
export const isExpired = (quote) => Boolean(quote?.validUntil) && quote.validUntil < todayIso()

export function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// The server's message for a failed request, or a fallback.
export const errorMessage = (err, fallback) => err.response?.data?.error || fallback
