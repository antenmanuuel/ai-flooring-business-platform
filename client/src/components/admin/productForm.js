// The product form's fields, rules and conversions, used by ProductFormModal.

export const EMPTY_FORM = {
  name: '',
  category: 'Hardwood',
  manufacturer: '',
  style: '',
  color: '',
  unitPrice: '',
  pricingUnit: 'sq ft',
  dimensions: '',
  coveragePerBox: '',
  description: '',
}

export const CATEGORIES = ['Hardwood', 'Engineered wood', 'Vinyl plank', 'Porcelain tile', 'Ceramic tile', 'Laminate', 'Carpet']
export const PRICING_UNITS = [
  { value: 'sq ft', label: 'per sq ft' },
  { value: 'box', label: 'per box' },
  { value: 'piece', label: 'per piece' },
  { value: 'roll', label: 'per roll' },
]

// Every field counts as touched once Anna tries to save, so all errors show.
export const ALL_TOUCHED = Object.fromEntries(Object.keys(EMPTY_FORM).map((name) => [name, true]))

// A plain number with at most 2 decimal places, e.g. 7, 7.5 or 7.50.
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/

// Same rules as the server (AdminProductController), checked live as Anna types.
export function validate(form) {
  const errors = {}
  const required = [
    ['name', 'Name', 100],
    ['manufacturer', 'Manufacturer', 100],
    ['style', 'Material / style', 100],
    ['color', 'Color', 50],
  ]
  for (const [field, label, max] of required) {
    const value = form[field].trim()
    if (!value) errors[field] = `${label} is required.`
    else if (value.length > max) errors[field] = `${label} must be ${max} characters or fewer.`
  }

  const priceText = String(form.unitPrice).trim()
  const price = Number(form.unitPrice)
  if (priceText === '' || !Number.isFinite(price)) errors.unitPrice = 'Unit price is required.'
  else if (price < 0) errors.unitPrice = "Unit price can't be negative."
  else if (!MONEY_PATTERN.test(priceText)) errors.unitPrice = 'Enter a price like 7.50 (up to 2 decimal places).'
  else if (price > 99999999.99) errors.unitPrice = 'Unit price is too large.'

  if (form.dimensions.trim().length > 50) errors.dimensions = 'Dimensions must be 50 characters or fewer.'

  const coverageText = String(form.coveragePerBox).trim()
  if (coverageText !== '') {
    const coverage = Number(form.coveragePerBox)
    if (!Number.isFinite(coverage) || coverage < 0 || coverage > 999999.99 || !MONEY_PATTERN.test(coverageText)) {
      errors.coveragePerBox = 'Coverage must be a number between 0 and 999,999.99, with up to 2 decimal places.'
    }
  }
  return errors
}

// Same image rules as the server (ImageStorage).
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export function validateImage(file) {
  if (!IMAGE_TYPES.includes(file.type)) return 'Image must be a JPG, PNG or WebP file.'
  if (file.size > MAX_IMAGE_BYTES) return 'Image must be 5 MB or smaller.'
  return ''
}

// The form's values for an existing product (null = a new one).
export function formFor(product) {
  if (!product) return EMPTY_FORM
  return {
    name: product.name || '',
    category: product.category || 'Hardwood',
    manufacturer: product.manufacturer || '',
    style: product.style || '',
    color: product.color || '',
    unitPrice: product.unitPrice ?? '',
    pricingUnit: product.pricingUnit || 'sq ft',
    dimensions: product.dimensions || '',
    coveragePerBox: product.coveragePerBox ?? '',
    description: product.description || '',
  }
}

// What the server receives: multipart/form-data, so a photo can go along with the text fields. Without a new file
// and without a preview, the product has no photo (none chosen, or the old one was removed).
export function toFormData(form, imageFile, hasPreview) {
  const payload = {
    name: form.name.trim(),
    category: form.category,
    manufacturer: form.manufacturer.trim(),
    style: form.style.trim(),
    color: form.color.trim(),
    unitPrice: parseFloat(form.unitPrice),
    pricingUnit: form.pricingUnit,
    dimensions: form.dimensions.trim() || null,
    coveragePerBox: form.coveragePerBox !== '' ? parseFloat(form.coveragePerBox) : null,
    description: form.description.trim() || null,
  }
  const formData = new FormData()
  for (const [key, value] of Object.entries(payload)) {
    if (value !== null) formData.append(key, value)
  }
  if (imageFile) formData.append('image', imageFile)
  else if (!hasPreview) formData.append('removeImage', 'true')
  return formData
}

// "3¼" planks · 22 sq ft/box" for the table.
export function sizeAndCoverage(product) {
  const parts = []
  if (product.dimensions) parts.push(product.dimensions)
  if (product.coveragePerBox) parts.push(`${Number(product.coveragePerBox)} sq ft/box`)
  return parts.length > 0 ? parts.join(' · ') : '—'
}

// The server's error message, or a fallback if there isn't one.
export const errorMessage = (err, fallback) => err.response?.data?.error || fallback
