// The quote request form's rules, estimate and conversions (used by pages/RequestQuote.jsx).

export const PATTERNS = ['Straight', 'Diagonal', 'Herringbone', 'Chevron']
export const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

// Photos of the project: up to 5 per request, same file rules as product photos (the server's ImageStorage).
export const MAX_PHOTOS = 5
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_PHOTO_BYTES = 5 * 1024 * 1024

export const inputClass =
  'mt-1.5 block w-full rounded-md border border-line bg-white px-3.5 py-2.5 text-sm placeholder:text-muted/80 focus:border-copper focus:ring-2 focus:ring-copper/25 focus:outline-none'

export const emptyRoom = (id) => ({
  id,
  name: '',
  productId: '',
  length: '',
  width: '',
  area: '',
  currentFlooring: '',
  pattern: 'Straight',
  removeExisting: false,
})

// The service address starts as the address on the client's account.
export const accountAddress = (client) =>
  [client.address, client.city, `${client.state ?? ''} ${client.zipCode ?? ''}`.trim()].filter(Boolean).join(', ')

// Square feet of a room: the total area if it was typed in, otherwise length × width.
export function roomArea(room) {
  const value = room.area !== '' ? Number(room.area) : Number(room.length) * Number(room.width)
  return Number.isFinite(value) && value > 0 ? value : 0
}

// Material cost for one room, or null when it can't be worked out from square feet
// (products sold per piece or per roll, or a box product with no coverage set).
export function roomEstimate(room, product) {
  if (!product) return 0
  const area = roomArea(room)
  const price = Number(product.unitPrice)
  if (product.pricingUnit === 'sq ft') return area * price
  if (product.pricingUnit === 'box' && Number(product.coveragePerBox) > 0) {
    return Math.ceil(area / Number(product.coveragePerBox)) * price
  }
  return null
}

// Today's date as yyyy-mm-dd, so the date picker can't go into the past.
export function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// The main checks, done before sending. The server checks everything again.
export function validate(details, rooms) {
  const errors = {}
  if (!details.address.trim()) errors.address = 'Service address is required.'
  rooms.forEach((room, i) => {
    if (!room.name.trim()) errors[`rooms.${i}.name`] = 'Room name is required.'
    if (!room.productId) errors[`rooms.${i}.productId`] = 'Choose a flooring product.'
    if (roomArea(room) === 0) errors[`rooms.${i}.area`] = 'Enter the length and width, or the total area.'
  })
  return errors
}

// Splits newly chosen files into the ones to keep and messages about the rest, given how many are already added.
export function checkPhotos(files, alreadyAdded) {
  const accepted = []
  const problems = []
  for (const file of files) {
    if (!PHOTO_TYPES.includes(file.type)) {
      problems.push(`${file.name} must be a JPG, PNG or WebP file.`)
    } else if (file.size > MAX_PHOTO_BYTES) {
      problems.push(`${file.name} must be 5 MB or smaller.`)
    } else if (alreadyAdded + accepted.length >= MAX_PHOTOS) {
      problems.push(`You can add up to ${MAX_PHOTOS} photos.`)
      break
    } else {
      accepted.push(file)
    }
  }
  return { accepted, problems }
}

// What the server receives: multipart/form-data with the form as JSON in "data", plus the new photo files.
// keptPhotos (when editing): URLs of the request's current photos to keep; the others are removed.
export function toFormData(details, rooms, photos, keptPhotos) {
  const data = { ...details, rooms: rooms.map((room) => ({ ...room, id: undefined })) }
  if (keptPhotos) data.keepPhotos = keptPhotos
  const formData = new FormData()
  formData.append('data', JSON.stringify(data))
  for (const photo of photos) formData.append('photos', photo.file)
  return formData
}

// The form's starting values for an existing request (editing it).
export function detailsFrom(request) {
  return {
    address: request.serviceAddress,
    preferredDate: request.preferredDate ?? '',
    budget: request.budget ?? '',
    notes: request.notes ?? '',
  }
}

export function roomsFrom(request) {
  return request.rooms.map((room, i) => {
    const measured = room.length !== null && room.width !== null
    return {
      id: i + 1,
      name: room.name,
      productId: String(room.productId),
      length: measured ? String(room.length) : '',
      width: measured ? String(room.width) : '',
      area: measured ? '' : String(room.area),
      currentFlooring: room.currentFlooring ?? '',
      pattern: room.pattern,
      removeExisting: room.removeExisting,
    }
  })
}
