import Field from './Field'
import { PATTERNS, inputClass, money, roomArea } from './quoteForm'

// One room of the quote request: name, product, size, current floor, pattern and removal, with its area and
// materials estimate. onChange(name, value) updates a field; onRemove is omitted for the only room.
function RoomFields({ room, index, products, errors, estimate, onChange, onRemove }) {
  const categories = [...new Set(products.map((p) => p.category))]
  const product = products.find((p) => String(p.productId) === String(room.productId))
  const errorFor = (name) => errors[`rooms.${index}.${name}`]
  const update = (name) => (e) => onChange(name, e.target.value)

  return (
    <fieldset className="mt-4 rounded-lg border border-line bg-white/60 px-5 pt-2 pb-5">
      <legend className="px-2 text-sm font-medium">Room {index + 1}</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Room name" error={errorFor('name')}>
          <input className={inputClass} placeholder="Kitchen" value={room.name} onChange={update('name')} />
        </Field>
        <Field label="Flooring product" error={errorFor('productId')}>
          <select className={inputClass} value={room.productId} onChange={update('productId')}>
            <option value="">Select flooring</option>
            {categories.map((category) => (
              <optgroup key={category} label={category}>
                {products
                  .filter((p) => p.category === category)
                  .map((p) => (
                    <option key={p.productId} value={p.productId}>
                      {p.name} ({money.format(p.unitPrice)}/{p.pricingUnit})
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Length (ft)" error={errorFor('length')}>
            <input type="number" min="0" step="0.1" className={inputClass} value={room.length} onChange={update('length')} />
          </Field>
          <Field label="Width (ft)" error={errorFor('width')}>
            <input type="number" min="0" step="0.1" className={inputClass} value={room.width} onChange={update('width')} />
          </Field>
        </div>
        <Field label="Or total area (sq ft)" error={errorFor('area')}>
          <input type="number" min="0" step="0.1" className={inputClass} value={room.area} onChange={update('area')} />
        </Field>

        <Field label="Current flooring" error={errorFor('currentFlooring')}>
          <input
            className={inputClass}
            placeholder="Carpet, tile, concrete..."
            value={room.currentFlooring}
            onChange={update('currentFlooring')}
          />
        </Field>
        <Field label="Installation pattern" error={errorFor('pattern')}>
          <select className={inputClass} value={room.pattern} onChange={update('pattern')}>
            {PATTERNS.map((pattern) => (
              <option key={pattern}>{pattern}</option>
            ))}
          </select>
        </Field>
      </div>

      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={room.removeExisting} onChange={(e) => onChange('removeExisting', e.target.checked)} />
        Remove existing flooring
      </label>

      <div className="mt-3 flex items-center justify-between text-xs text-muted">
        <span>
          {roomArea(room).toLocaleString('en-US')} sq ft
          {product && (estimate === null ? ' · Anna will price this product in your quote' : ` · ${money.format(estimate)}`)}
        </span>
        {onRemove && (
          <button type="button" onClick={onRemove} className="text-red-700 hover:underline">
            Remove room
          </button>
        )}
      </div>
    </fieldset>
  )
}

export default RoomFields
