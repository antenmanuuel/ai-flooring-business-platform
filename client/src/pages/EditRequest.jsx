import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router'
import api from '../api/client'
import { useAuth } from '../auth/AuthContext'
import SiteHeader from '../components/SiteHeader'
import RequestForm from '../components/quote/RequestForm'
import { detailsFrom, roomsFrom } from '../components/quote/quoteForm'

// Changing a request (details, rooms and photos) while it waits for Anna's first quote:
// PUT /api/client/requests/:id with the same form as sending one.
function EditRequest() {
  const { client, loading } = useAuth()
  const location = useLocation()
  if (loading) return null
  if (!client) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (client.role === 'admin') return <Navigate to="/admin" replace />
  return <EditForm />
}

function EditForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [request, setRequest] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .get(`/client/requests/${id}`)
      .then(({ data }) => setRequest(data.request))
      .catch((err) =>
        setError(err.response?.status === 404 ? 'Project not found.' : 'Could not load this request. Please refresh the page.'),
      )
  }, [id])

  async function save(formData) {
    await api.put(`/client/requests/${id}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-20 sm:px-6">
        <Link to={`/client/requests/${id}`} className="text-sm text-muted hover:text-copper">
          ← Back to the project
        </Link>
        <h1 className="mt-4 font-serif text-4xl font-medium tracking-tight">Change your request</h1>
        {error && (
          <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </p>
        )}
        {request && request.status !== 'pending' && (
          <p className="mt-6 rounded-lg border border-line bg-white/60 px-5 py-4">
            {['canceled', 'rejected'].includes(request.status)
              ? 'This request is closed, so it can’t be changed. Send a new quote request instead.'
              : 'Anna has already sent a quote for this request, so it can’t be changed here. Send her a message on the project page instead.'}
          </p>
        )}
        {request?.status === 'pending' && (
          <RequestForm
            initialDetails={detailsFrom(request)}
            initialRooms={roomsFrom(request)}
            savedPhotos={request.photos}
            submitLabel="Save changes"
            onSubmit={save}
            onSaved={() => navigate(`/client/requests/${id}`, { state: { notice: 'Your changes are saved.' } })}
          />
        )}
      </main>
    </div>
  )
}

export default EditRequest
