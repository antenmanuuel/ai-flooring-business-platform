import { useState } from 'react'
import api from '../../api/client'
import { errorMessage } from '../../requestHelpers'
import { darkButton, plainButton } from '../../pages/admin/clientHelpers'

const FIELDS = [
  ['firstName', 'First name'],
  ['lastName', 'Last name'],
  ['email', 'Email'],
  ['phone', 'Phone number'],
  ['address', 'Street address'],
  ['city', 'City'],
  ['state', 'State'],
  ['zipCode', 'ZIP code'],
  ['country', 'Country'],
]

// Anna edits a client's contact details (PUT /api/admin/clients/:id), checked like registration. The client stays
// logged in. Calls onSaved with the updated client.
function ClientEditForm({ client, onSaved, onCancel }) {
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map(([name]) => [name, client[name] ?? ''])))
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setFormError('')
    try {
      const { data } = await api.put(`/admin/clients/${client.id}`, form)
      onSaved(data.client)
    } catch (err) {
      setErrors(err.response?.data?.fields ?? {})
      setFormError(errorMessage(err, 'Could not save the changes.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2" aria-label="Edit contact details">
      {FIELDS.map(([name, label]) => (
        <label key={name} className="text-sm font-medium">
          {label}
          <input
            name={name}
            value={form[name]}
            onChange={(e) => {
              setForm({ ...form, [name]: e.target.value })
              setErrors({ ...errors, [name]: undefined })
            }}
            aria-invalid={errors[name] ? true : undefined}
            className={`mt-1 block w-full rounded-md border bg-white px-3 py-2 text-sm ${errors[name] ? 'border-red-400' : 'border-line'}`}
          />
          {errors[name] && <span className="mt-1 block text-xs text-red-700">{errors[name]}</span>}
        </label>
      ))}
      {formError && (
        <p role="alert" className="text-sm text-red-700 sm:col-span-2">
          {formError}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={saving} className={`${darkButton} disabled:opacity-60`}>
          {saving ? 'Saving…' : 'Save details'}
        </button>
        <button type="button" onClick={onCancel} className={plainButton}>
          Cancel
        </button>
      </div>
    </form>
  )
}

export default ClientEditForm
