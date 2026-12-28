// Building a quote on Anna's request page: the starting lines, the totals, and what's sent to the server.

// Extra material for waste and cuts on per-square-foot products (the guides promise it's included): 10%, as a
// percentage so the math stays in whole numbers (100 * 1.1 is 110.00000000000001 in floating point).
export const WASTE_PERCENT = 10

// Square feet to order for an area, waste included, rounded up to a whole square foot.
export const withWaste = (area) => Math.ceil((Math.round(area * 100) * (100 + WASTE_PERCENT)) / 10000)

let nextKey = 1
const line = (fields) => ({ key: nextKey++, kind: 'material', description: '', quantity: '', unit: 'sq ft', unitPrice: '', ...fields })

export const emptyLine = () => line({ kind: 'other', unit: 'item' })

// Starting lines: the previous quote's (for a revision), or one material and one installation line per room, plus
// removal where the client asked for it. Labor and removal prices are left for Anna to fill in.
export function draftFor(request, previousQuote) {
  if (previousQuote) {
    return previousQuote.items.map((item) =>
      line({ ...item, quantity: String(item.quantity), unitPrice: String(item.unitPrice) }),
    )
  }
  const lines = []
  for (const room of request.rooms) {
    const area = Number(room.area)
    const perSqFt = room.pricingUnit === 'sq ft'
    // Boxes: enough to cover the area plus waste, rounded up to whole boxes.
    const coverage = Number(room.coveragePerBox)
    const perBox = room.pricingUnit === 'box' && coverage > 0
    const withAllowance = perSqFt || perBox
    lines.push(
      line({
        kind: 'material',
        description: `${room.productName} for ${room.name}${withAllowance ? ' (incl. 10% for waste and cuts)' : ''}`,
        quantity: perSqFt ? String(withWaste(area)) : perBox ? String(Math.ceil(withWaste(area) / coverage)) : '1',
        unit: room.pricingUnit,
        unitPrice: String(room.unitPrice),
      }),
      line({ kind: 'labor', description: `Installation, ${room.name}`, quantity: String(area), unit: 'sq ft' }),
    )
    if (room.removeExisting) {
      lines.push(
        line({
          kind: 'removal',
          description: `Remove and haul away ${room.currentFlooring || 'existing flooring'}, ${room.name}`,
          quantity: String(area),
          unit: 'sq ft',
        }),
      )
    }
  }
  return lines
}

// A line's amount in cents (whole numbers avoid floating-point drift), or null if it can't be worked out yet.
function cents(item) {
  const quantity = Number(item.quantity)
  const price = Number(item.unitPrice)
  if (item.quantity === '' || item.unitPrice === '' || !Number.isFinite(quantity) || !Number.isFinite(price)) return null
  return Math.round(quantity * price * 100)
}

export const lineAmount = (item) => {
  const c = cents(item)
  return c === null ? null : c / 100
}

// Subtotal, tax and total, rounded like the server does.
export function totals(items, taxRate) {
  const subtotal = items.reduce((sum, item) => sum + (cents(item) ?? 0), 0)
  const rate = Number(taxRate) || 0
  const tax = Math.round((subtotal * rate) / 100)
  return { subtotal: subtotal / 100, tax: tax / 100, total: (subtotal + tax) / 100 }
}

export function toPayload({ items, taxRate, message, validUntil }) {
  return {
    message,
    validUntil,
    taxRate,
    items: items.map(({ kind, description, quantity, unit, unitPrice }) => ({ kind, description, quantity, unit, unitPrice })),
  }
}
