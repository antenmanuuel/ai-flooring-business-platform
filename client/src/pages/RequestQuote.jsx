import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import api from '../api/client'
import { useAuth } from '../auth/AuthContext'
import SiteHeader from '../components/SiteHeader'
import Field from '../components/quote/Field'
import PhotoPicker from '../components/quote/PhotoPicker'
import QuoteSent from '../components/quote/QuoteSent'
import RoomFields from '../components/quote/RoomFields'
import {
  accountAddress,
  checkPhotos,
  emptyRoom,
  inputClass,
  money,
  roomArea,
  roomEstimate,
  toFormData,
  today,
  validate,
} from '../components/quote/quoteForm'

// The quote request form. The rooms use products from Anna's catalog, and the request is saved with
// POST /api/client/requests (photos included). Only logged-in clients can open it; Anna is sent to her dashboard.
function RequestQuote() {
  const { client, loading } = useAuth()
  const location = useLocation()

  if (loading) return null
  if (!client) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (client.role === 'admin') return <Navigate to="/admin" replace />

  return <RequestForm client={client} />
}

// Photos chosen so far ({ id, file, url }); their local previews are freed when removed or when leaving the page.
function usePhotos() {
  const [photos, setPhotos] = useState([])
  const [error, setError] = useState('')
  const nextId = useRef(1)
  const photosRef = useRef(photos)
  useEffect(() => {
    photosRef.current = photos
  }, [photos])
  useEffect(() => () => photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)), [])

  function add(files) {
    const { accepted, problems } = checkPhotos(files, photos.length)
    const added = accepted.map((file) => ({ id: nextId.current++, file, url: URL.createObjectURL(file) }))
    setPhotos([...photos, ...added])
    setError(problems.join(' '))
  }

  function remove(id) {
    URL.revokeObjectURL(photos.find((p) => p.id === id).url)
    setPhotos(photos.filter((p) => p.id !== id))
    setError('')
  }

  return { photos, error, setError, add, remove }
}

function RequestForm({ client }) {
  const [details, setDetails] = useState({ address: accountAddress(client), preferredDate: '', budget: '', notes: '' })
  const [rooms, setRooms] = useState([emptyRoom(1)])
  const nextRoomId = useRef(2)
  const photos = usePhotos()

  // Sending: field errors (from the checks or from the server), a message at the bottom, and the new
  // request's number once it's saved.
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sentId, setSentId] = useState(null)

  // Products from Anna's catalog (the admin Products page), grouped by category in the dropdown.
  const [products, setProducts] = useState([])
  const [productsError, setProductsError] = useState(false)
  useEffect(() => {
    api
      .get('/products')
      .then(({ data }) => setProducts(data))
      .catch(() => setProductsError(true))
  }, [])
  const findProduct = (id) => products.find((p) => String(p.productId) === String(id))

  // Typing in a field clears its error.
  const clearError = (key) => {
    if (errors[key]) setErrors({ ...errors, [key]: undefined })
    setFormError('')
  }

  const setDetail = (name) => (e) => {
    setDetails({ ...details, [name]: e.target.value })
    clearError(name)
  }

  function updateRoom(id, index, name, value) {
    setRooms(rooms.map((room) => (room.id === id ? { ...room, [name]: value } : room)))
    // Length, width and total area all clear the room's area error.
    clearError(`rooms.${index}.${['length', 'width'].includes(name) ? 'area' : name}`)
  }

  function addRoom() {
    setRooms([...rooms, emptyRoom(nextRoomId.current++)])
  }

  function removeRoom(id) {
    setRooms(rooms.filter((room) => room.id !== id))
    // Room numbers shift, so clear the room errors; they come back on the next send if still wrong.
    setErrors(Object.fromEntries(Object.entries(errors).filter(([key]) => !key.startsWith('rooms.'))))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setFormError('')
    const problems = validate(details, rooms)
    if (Object.keys(problems).length > 0) {
      setErrors(problems)
      setFormError('Please fix the highlighted fields.')
      return
    }

    setSubmitting(true)
    try {
      const { data } = await api.post('/client/requests', toFormData(details, rooms, photos.photos), {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setSentId(data.id)
      window.scrollTo(0, 0)
    } catch (err) {
      const body = err.response?.data
      if (body?.fields) setErrors(body.fields)
      if (body?.fields?.photos) photos.setError(body.fields.photos)
      setFormError(body?.error || 'Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (sentId) return <QuoteSent requestId={sentId} firstName={client.firstName} />

  // Totals for the bottom of the form.
  const totalArea = rooms.reduce((sum, room) => sum + roomArea(room), 0)
  const estimates = rooms.map((room) => roomEstimate(room, findProduct(room.productId)))
  const totalEstimate = estimates.reduce((sum, value) => sum + (value ?? 0), 0)
  const someNotEstimated = estimates.some((value) => value === null)

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-20 sm:px-6">
        <Link to="/client" className="text-sm text-muted hover:text-copper">
          ← My dashboard
        </Link>
        <h1 className="mt-4 font-serif text-4xl font-medium tracking-tight">Request a quote</h1>

        <form onSubmit={handleSubmit} noValidate>
          <h2 className="mt-8 font-serif text-2xl font-medium">Project details</h2>
          <div className="mt-4 space-y-4">
            <Field label="Service address" error={errors.address}>
              <input className={inputClass} value={details.address} onChange={setDetail('address')} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Preferred installation date" error={errors.preferredDate}>
                <input
                  type="date"
                  min={today()}
                  className={inputClass}
                  value={details.preferredDate}
                  onChange={setDetail('preferredDate')}
                />
              </Field>
              <Field label="Budget ($, optional)" error={errors.budget}>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className={inputClass}
                  value={details.budget}
                  onChange={setDetail('budget')}
                />
              </Field>
            </div>
          </div>

          <h2 className="mt-10 font-serif text-2xl font-medium">Rooms &amp; flooring</h2>
          {productsError && (
            <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              Could not load the flooring products. Please refresh the page.
            </p>
          )}
          {errors.rooms && <p className="mt-2 text-sm text-red-700">{errors.rooms}</p>}

          {rooms.map((room, index) => (
            <RoomFields
              key={room.id}
              room={room}
              index={index}
              products={products}
              errors={errors}
              estimate={estimates[index]}
              onChange={(name, value) => updateRoom(room.id, index, name, value)}
              onRemove={rooms.length > 1 ? () => removeRoom(room.id) : undefined}
            />
          ))}

          <button
            type="button"
            onClick={addRoom}
            className="mt-4 rounded-md border border-line bg-white px-4 py-2 text-sm font-medium hover:border-ink/30"
          >
            + Add room
          </button>

          <PhotoPicker photos={photos.photos} error={photos.error} onAdd={photos.add} onRemove={photos.remove} />

          <h2 className="mt-10 font-serif text-2xl font-medium">Notes</h2>
          <div className="mt-4">
            <Field label="Notes for Anna" error={errors.notes}>
              <textarea rows={3} className={inputClass} value={details.notes} onChange={setDetail('notes')} />
            </Field>
          </div>

          <div className="mt-10 border-t border-line pt-6">
            {formError && (
              <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {formError}
              </p>
            )}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-sm text-muted">
                  {rooms.length} {rooms.length === 1 ? 'room' : 'rooms'} · {totalArea.toLocaleString('en-US')} sq ft
                </p>
                <p className="mt-1 font-serif text-2xl font-medium">Materials estimate {money.format(totalEstimate)}</p>
                <p className="mt-1 text-xs text-muted">
                  Before labor, removal, waste, and other charges.
                  {someNotEstimated && ' Some products are priced in your quote instead.'}
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-espresso px-5 py-3 text-sm font-medium text-white hover:bg-espresso-dark disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? 'Sending…' : 'Send quote request'}
              </button>
            </div>
          </div>
        </form>
      </main>
    </div>
  )
}

export default RequestQuote
