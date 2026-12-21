import RequestRoomsTable from '../RequestRoomsTable'
import { formatDay } from '../../requestHelpers'

// What the client asked for: address, preferred date, contact, rooms, notes and photos (Anna's pages).
function RequestSummary({ request }) {
  return (
    <>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-muted">Service address</dt>
          <dd>{request.serviceAddress}</dd>
        </div>
        <div>
          <dt className="text-muted">Preferred installation</dt>
          <dd>{request.preferredDate ? formatDay(request.preferredDate) : 'Flexible'}</dd>
        </div>
        <div>
          <dt className="text-muted">Contact</dt>
          <dd>
            {request.client.email} · {request.client.phone}
          </dd>
        </div>
      </dl>

      <div className="mt-4">
        <RequestRoomsTable rooms={request.rooms} totalArea={request.totalArea} />
      </div>

      {request.notes && (
        <p className="mt-4 text-sm">
          <span className="text-muted">Notes: </span>“{request.notes}”
        </p>
      )}

      {request.photos.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-3">
          {request.photos.map((url, i) => (
            <a key={url} href={url} target="_blank" rel="noreferrer" title="Open full size">
              <img
                src={url}
                alt={`Photo ${i + 1} for request R-${request.id}`}
                className="h-20 w-20 rounded-md border border-line object-cover hover:opacity-90"
              />
            </a>
          ))}
        </div>
      )}
    </>
  )
}

export default RequestSummary
