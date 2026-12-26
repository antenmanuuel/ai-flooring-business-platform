import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import api from '../../api/client'
import ContactDetailsForm from '../../components/ContactDetailsForm'

// Anna adds a client she's working with by phone (POST /api/admin/clients). The account is active right away; with
// the box ticked, the client is emailed a link to choose a password (valid 7 days) so they can log in later.
function NewClient() {
  const navigate = useNavigate()
  const [sendInvite, setSendInvite] = useState(true)

  return (
    <>
      <Link to="/admin/clients" className="text-sm text-muted hover:text-copper">
        ← Clients
      </Link>
      <h1 className="mt-3 font-serif text-4xl font-medium">Add a client</h1>
      <p className="mt-1 text-muted">For customers who call or walk in. You can send a quote request for them next.</p>
      <section className="mt-6 rounded-lg border border-line bg-cream p-6">
        <ContactDetailsForm
          submitLabel="Add client"
          save={async (form) => (await api.post('/admin/clients', { ...form, sendInvite })).data.client}
          onSaved={(client) =>
            navigate(`/admin/clients/${client.id}`, {
              state: { notice: sendInvite ? `${client.firstName} was added and emailed a link to log in.` : `${client.firstName} was added.` },
            })
          }
          onCancel={() => navigate('/admin/clients')}
        >
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={sendInvite} onChange={(e) => setSendInvite(e.target.checked)} />
            Email them a link to set a password and see their projects online
          </label>
        </ContactDetailsForm>
      </section>
    </>
  )
}

export default NewClient
