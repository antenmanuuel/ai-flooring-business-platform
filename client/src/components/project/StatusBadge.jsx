// A small colored label, e.g. <StatusBadge status={quoteStatus.sent} />. `client` uses the client's wording.
function StatusBadge({ status, client = false }) {
  if (!status) return null
  return (
    <span className={`rounded-full px-3 py-1 text-xs whitespace-nowrap ${status.className}`}>
      {client && status.clientLabel ? status.clientLabel : status.label}
    </span>
  )
}

export default StatusBadge
