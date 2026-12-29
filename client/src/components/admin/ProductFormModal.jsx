import { useEffect, useRef, useState } from 'react'
import api from '../../api/client'
import {
  ALL_TOUCHED,
  CATEGORIES,
  IMAGE_TYPES,
  PRICING_UNITS,
  errorMessage,
  formFor,
  toFormData,
  validate,
  validateImage,
} from './productForm'

// Red border when the field has an error, like the registration form.
const inputClass = (error) =>
  `w-full rounded-md border bg-white px-3 py-2 text-ink focus:ring-2 focus:outline-none ${
    error ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20' : 'border-line focus:border-espresso focus:ring-espresso/15'
  }`

// Label, the input itself, and a red error message underneath.
function Field({ name, label, error, children }) {
  return (
    <div>
      <label htmlFor={`product-${name}`} className="mb-1 block text-xs font-medium text-muted">
        {label}
      </label>
      {children}
      {error && (
        <p id={`product-${name}-error`} className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

// The photo: a preview (or "No photo"), and buttons to choose, replace or remove it.
function PhotoPicker({ preview, error, onChoose, onRemove }) {
  return (
    <div className="flex items-center gap-3">
      {preview ? (
        <img src={preview} alt="Product preview" className="h-20 w-20 rounded-md border border-line object-cover" />
      ) : (
        <div className="flex h-20 w-20 items-center justify-center rounded-md border border-dashed border-line bg-white text-xs text-muted">
          No photo
        </div>
      )}
      <div className="flex flex-col items-start gap-1.5">
        <label
          htmlFor="product-image"
          className="cursor-pointer rounded-md border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-sand"
        >
          {preview ? 'Replace photo' : 'Choose photo'}
        </label>
        <input
          id="product-image"
          type="file"
          accept={IMAGE_TYPES.join(',')}
          onChange={onChoose}
          aria-describedby={error ? 'product-image-error' : undefined}
          className="sr-only"
        />
        {preview && (
          <button type="button" onClick={onRemove} className="cursor-pointer text-xs font-medium text-red-600 hover:underline">
            Remove photo
          </button>
        )}
        <span className="text-xs text-muted">JPG, PNG or WebP, up to 5 MB.</span>
      </div>
    </div>
  )
}

// Adds a product (product = null) or edits one. Mount it fresh for each product (give it a key), so it starts with
// that product's values. Calls onSaved with the saved product from the server.
function ProductFormModal({ product, onSaved, onClose }) {
  const editing = product !== null
  const [form, setForm] = useState(() => formFor(product))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  // Fields Anna has typed in; their errors show live. Server errors show regardless.
  const [touched, setTouched] = useState({})
  const [serverErrors, setServerErrors] = useState({})
  // A newly chosen file (or null), and the preview: the saved photo's URL, or a local URL for a new file.
  const [imageFile, setImageFile] = useState(null)
  const [imagePreview, setImagePreview] = useState(product?.imageUrl || '')
  const [imageError, setImageError] = useState('')

  // Free the memory of a local file preview when it's replaced or the form closes.
  useEffect(() => () => imagePreview.startsWith('blob:') && URL.revokeObjectURL(imagePreview), [imagePreview])

  // A real dialog: it takes focus when it opens, keeps Tab inside it, closes on Escape, and gives focus back after.
  const dialogRef = useRef(null)
  useEffect(() => {
    const opener = document.activeElement
    dialogRef.current?.querySelector('input, select, textarea, button')?.focus()
    return () => opener?.focus?.()
  }, [])
  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const focusable = [...dialogRef.current.querySelectorAll('input, select, textarea, button, [href]')].filter(
      (el) => !el.disabled,
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  const clientErrors = validate(form)
  const errorFor = (name) => (touched[name] ? clientErrors[name] : undefined) || serverErrors[name]

  // Props shared by every input: id, value, change/blur handlers, red border and error link.
  function fieldProps(name) {
    const error = errorFor(name)
    return {
      id: `product-${name}`,
      name,
      value: form[name],
      onChange: (e) => {
        setForm({ ...form, [name]: e.target.value })
        if (serverErrors[name]) setServerErrors({ ...serverErrors, [name]: undefined })
        setFormError('')
      },
      onBlur: (e) => {
        if (e.target.value) setTouched({ ...touched, [name]: true })
      },
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? `product-${name}-error` : undefined,
      className: inputClass(error),
    }
  }

  function handleImageChange(e) {
    const file = e.target.files[0]
    e.target.value = '' // lets Anna pick the same file again after removing it
    if (!file) return
    const problem = validateImage(file)
    setImageError(problem)
    setServerErrors({ ...serverErrors, image: undefined })
    if (problem) return
    setImageFile(file)
    setImagePreview(URL.createObjectURL(file))
  }

  function handleRemoveImage() {
    setImageFile(null)
    setImagePreview('')
    setImageError('')
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setFormError('')
    setTouched(ALL_TOUCHED)
    // A rejected photo is never kept, so it doesn't block saving.
    if (Object.keys(clientErrors).length > 0) return

    setSaving(true)
    const formData = toFormData(form, imageFile, Boolean(imagePreview))
    const config = { headers: { 'Content-Type': 'multipart/form-data' } }
    try {
      const { data } = editing
        ? await api.put(`/admin/products/${product.productId}`, formData, config)
        : await api.post('/admin/products', formData, config)
      onSaved(data)
    } catch (err) {
      const fields = err.response?.data?.fields
      if (fields) {
        setServerErrors(fields)
        setFormError('Please fix the highlighted fields.')
      } else {
        setFormError(errorMessage(err, editing ? 'Failed to update product' : 'Failed to add product'))
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-dialog-title"
        onKeyDown={handleKeyDown}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-cream p-6 shadow-xl"
      >
        <h2 id="product-dialog-title" className="mb-4 font-serif text-xl font-semibold text-ink">
          {editing ? 'Edit product' : 'Add product'}
        </h2>

        {formError && (
          <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5 text-sm">
          <Field name="name" label="Product Name *" error={errorFor('name')}>
            <input type="text" maxLength={100} placeholder="e.g., Solid oak hardwood" {...fieldProps('name')} />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field name="category" label="Category / Type *">
              <select {...fieldProps('category')}>
                {/* Also list the product's current category if it isn't one of the standard ones. */}
                {(CATEGORIES.includes(form.category) ? CATEGORIES : [form.category, ...CATEGORIES]).map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="color" label="Color *" error={errorFor('color')}>
              <input type="text" maxLength={50} placeholder="e.g., Natural" {...fieldProps('color')} />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field name="manufacturer" label="Manufacturer / Brand *" error={errorFor('manufacturer')}>
              <input type="text" maxLength={100} placeholder="e.g., Bruce" {...fieldProps('manufacturer')} />
            </Field>
            <Field name="style" label="Material / Style *" error={errorFor('style')}>
              <input type="text" maxLength={100} placeholder='e.g., Plank 3¼"' {...fieldProps('style')} />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field name="unitPrice" label="Unit Price ($) *" error={errorFor('unitPrice')}>
              <input type="number" step="0.01" min="0" placeholder="7.50" {...fieldProps('unitPrice')} />
            </Field>
            <Field name="pricingUnit" label="Pricing Unit *">
              <select {...fieldProps('pricingUnit')}>
                {PRICING_UNITS.map((unit) => (
                  <option key={unit.value} value={unit.value}>
                    {unit.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field name="dimensions" label="Dimensions (optional)" error={errorFor('dimensions')}>
              <input type="text" maxLength={50} placeholder={`e.g., 12" × 24" or 12' roll`} {...fieldProps('dimensions')} />
            </Field>
            <Field name="coveragePerBox" label="Sq. Ft. / Box (optional)" error={errorFor('coveragePerBox')}>
              <input type="number" step="0.01" min="0" placeholder="22.0" {...fieldProps('coveragePerBox')} />
            </Field>
          </div>

          <Field name="description" label="Description (optional)" error={errorFor('description')}>
            <textarea rows={2} placeholder="e.g., Classic solid oak, refinishable." {...fieldProps('description')} />
          </Field>

          <Field name="image" label="Photo (optional)" error={imageError || serverErrors.image}>
            <PhotoPicker
              preview={imagePreview}
              error={imageError || serverErrors.image}
              onChoose={handleImageChange}
              onRemove={handleRemoveImage}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 font-medium text-ink hover:bg-sand"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="cursor-pointer rounded-md bg-espresso px-4 py-2 font-medium text-cream hover:bg-espresso-dark disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Update product' : 'Save product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default ProductFormModal
