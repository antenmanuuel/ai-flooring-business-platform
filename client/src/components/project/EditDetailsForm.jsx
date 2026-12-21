import { useState } from 'react'
import api from '../../api/client'
import { errorMessage, todayIso } from '../../requestHelpers'

const input = 'mt-1.5 block w-full rounded-md border bg-white px-3 py-2 text-sm'

// The client changes a request's details while it's waiting for a quote (PATCH /api/client/requests/:id).
function EditDetailsForm({ request, onSaved, onCancel }) {
  const [form, setForm] = useState({
    address: request.serviceAddress,
    preferredDate: request.preferredDate ?? '',
    budget: request.budget ?? '',
    notes: request.notes ?? '',
  })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value })
  const cls = (name) => `${input} ${errors[name] ? 'border-red-400' : 'border-line'}`

  async function submit(e) {
    e.preventDefault()
    setFormError('')
    try {
      await api.patch(`/client/requests/${request.id}`, form)
      onSaved()
    } catch (err) {
      setErrors(err.response?.data?.fields ?? {})
      setFormError(errorMessage(err, 'Could not save your changes.'))
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 grid gap-4 rounded-lg border border-line bg-white/60 p-5 sm:grid-cols-3" aria-label="Edit project details">
      <label className="text-sm font-medium sm:col-span-3">
        Service address
        <input value={form.address} onChange={set('address')} className={cls('address')} />
        {errors.address && <span className="mt-1 block text-xs text-red-700">{errors.address}</span>}
      </label>
      <label className="text-sm font-medium">
        Preferred installation date
        <input type="date" min={todayIso()} value={form.preferredDate} onChange={set('preferredDate')} className={cls('preferredDate')} />
        {errors.preferredDate && <span className="mt-1 block text-xs text-red-700">{errors.preferredDate}</span>}
      </label>
      <label className="text-sm font-medium">
        Budget ($, optional)
        <input type="number" min="0" step="0.01" value={form.budget} onChange={set('budget')} className={cls('budget')} />
        {errors.budget && <span className="mt-1 block text-xs text-red-700">{errors.budget}</span>}
      </label>
      <label className="text-sm font-medium sm:col-span-3">
        Notes for Anna
        <textarea rows={3} value={form.notes} onChange={set('notes')} className={cls('notes')} />
      </label>
      {formError && <p role="alert" className="text-sm text-red-700 sm:col-span-3">{formError}</p>}
      <div className="flex gap-2 sm:col-span-3">
        <button type="submit" className="rounded-md bg-espresso px-4 py-2 text-sm text-white hover:bg-espresso-dark">
          Save changes
        </button>
        <button type="button" onClick={onCancel} className="rounded-md border border-line bg-white px-4 py-2 text-sm hover:border-ink/30">
          Cancel
        </button>
      </div>
    </form>
  )
}

export default EditDetailsForm
