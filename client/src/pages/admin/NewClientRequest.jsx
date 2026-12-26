import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import api from '../../api/client'
import RequestForm from '../../components/quote/RequestForm'
import { accountAddress } from '../../components/quote/quoteForm'
import { fullName } from './clientHelpers'

// Anna sends a quote request for a client, e.g. from a phone call (POST /api/admin/clients/:id/requests), using the
// same form clients use. Afterwards she's taken to the new request to write the quote.
function NewClientRequest() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [client, setClient] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get(`/admin/clients/${id}`)
      .then(({ data }) => setClient(data.client))
      .catch((err) => setError(err.response?.status === 404 ? 'Client not found.' : 'Could not load this client.'))
  }, [id])

  async function send(formData) {
    const { data } = await api.post(`/admin/clients/${id}/requests`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return data.id
  }

  return (
    <>
      <Link to={`/admin/clients/${id}`} className="text-sm text-muted hover:text-copper">
        ← {client ? fullName(client) : 'Client'}
      </Link>
      <h1 className="mt-3 font-serif text-4xl font-medium">New request{client && ` for ${fullName(client)}`}</h1>
      {error && (
        <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {client && (
        <div className="max-w-3xl">
          <RequestForm
            initialDetails={{ address: accountAddress(client), preferredDate: '', budget: '', notes: '' }}
            submitLabel="Save request"
            onSubmit={send}
            onSaved={(requestId) => navigate(`/admin/requests/${requestId}`)}
          />
        </div>
      )}
    </>
  )
}

export default NewClientRequest
