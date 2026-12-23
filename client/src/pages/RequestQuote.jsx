import { Link, Navigate, useLocation } from 'react-router'
import { useState } from 'react'
import api from '../api/client'
import { useAuth } from '../auth/AuthContext'
import SiteHeader from '../components/SiteHeader'
import QuoteSent from '../components/quote/QuoteSent'
import RequestForm from '../components/quote/RequestForm'
import { accountAddress } from '../components/quote/quoteForm'

// "Request a quote": the request form, saved with POST /api/client/requests (photos included). Only logged-in
// clients can open it; Anna is sent to her dashboard.
function RequestQuote() {
  const { client, loading } = useAuth()
  const location = useLocation()
  const [sentId, setSentId] = useState(null)

  if (loading) return null
  if (!client) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (client.role === 'admin') return <Navigate to="/admin" replace />
  if (sentId) return <QuoteSent requestId={sentId} firstName={client.firstName} />

  async function send(formData) {
    const { data } = await api.post('/client/requests', formData, { headers: { 'Content-Type': 'multipart/form-data' } })
    return data.id
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-20 sm:px-6">
        <Link to="/client" className="text-sm text-muted hover:text-copper">
          ← My dashboard
        </Link>
        <h1 className="mt-4 font-serif text-4xl font-medium tracking-tight">Request a quote</h1>
        <RequestForm
          initialDetails={{ address: accountAddress(client), preferredDate: '', budget: '', notes: '' }}
          onSubmit={send}
          onSaved={(id) => {
            setSentId(id)
            window.scrollTo(0, 0)
          }}
        />
      </main>
    </div>
  )
}

export default RequestQuote
