import { useState } from 'react'
import { errorMessage } from '../requestHelpers'
import { darkButton, plainButton } from '../pages/admin/clientHelpers'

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

// A client's contact details, checked by the server like registration. Used when Anna edits a client or adds one
// (a phone customer), and when clients edit their own. save(form) sends it and returns what onSaved receives;
// `children` go above the buttons (e.g. Anna's "email them a link" checkbox).
function ContactDetailsForm({ client = {}, save, onSaved, onCancel, submitLabel = 'Save details', children }) {
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map(([name]) => [name, client[name] ?? ''])))
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setFormError('')
    try {
      onSaved(await save(form))
    } catch (err) {
      setErrors(err.response?.data?.fields ?? {})
      setFormError(errorMessage(err, 'Could not save the changes.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2" aria-label="Contact details">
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
      {children && <div className="sm:col-span-2">{children}</div>}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={saving} className={`${darkButton} disabled:opacity-60`}>
          {saving ? 'Saving…' : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className={plainButton}>
          Cancel
        </button>
      </div>
    </form>
  )
}

export default ContactDetailsForm
