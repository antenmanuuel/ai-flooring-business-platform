import { describe, expect, it } from 'vitest'
import { draftFor, lineAmount, toPayload, totals, withWaste } from './quoteDraft'

const request = {
  id: 1002,
  rooms: [
    { name: 'Living room', productName: 'Natural White Oak', unitPrice: 7.5, pricingUnit: 'sq ft', area: 252, removeExisting: true, currentFlooring: 'Carpet' },
    { name: 'Hallway', productName: 'Gray Plank', unitPrice: 40, pricingUnit: 'box', area: 60, removeExisting: false },
  ],
}

describe('quote draft', () => {
  it("starts with material and installation per room, plus removal where it's asked for", () => {
    const lines = draftFor(request)
    expect(lines.map((l) => l.kind)).toEqual(['material', 'labor', 'removal', 'material', 'labor'])
    // 252 sq ft + 10% for waste and cuts, rounded up
    expect(lines[0]).toMatchObject({ description: 'Natural White Oak for Living room (incl. 10% for waste and cuts)', quantity: '278', unit: 'sq ft', unitPrice: '7.5' })
    expect(lines[2].description).toBe('Remove and haul away Carpet, Living room')
    // Products not priced per square foot start at 1 for Anna to adjust; labor prices start empty.
    expect(lines[3]).toMatchObject({ quantity: '1', unit: 'box', unitPrice: '40' })
    expect(lines[1].unitPrice).toBe('')
  })

  it('counts whole boxes, with waste, when the box coverage is known', () => {
    const room = { name: 'Hallway', productName: 'Gray Plank', unitPrice: 40, pricingUnit: 'box', coveragePerBox: 20, area: 60 }
    // 60 sq ft + 10% = 66 sq ft, at 20 sq ft a box: 4 boxes.
    expect(draftFor({ rooms: [room] })[0]).toMatchObject({ quantity: '4', unit: 'box', description: 'Gray Plank for Hallway (incl. 10% for waste and cuts)' })
  })

  it('adds 10% for waste without floating-point surprises', () => {
    expect(withWaste(100)).toBe(110) // 100 * 1.1 would round up to 111
    expect(withWaste(252)).toBe(278)
    expect(withWaste(12.5)).toBe(14)
  })

  it('a revision starts from the previous quote', () => {
    const previous = { items: [{ kind: 'labor', description: 'Install', quantity: 6, unit: 'hour', unitPrice: 55, amount: 330 }] }
    expect(draftFor(request, previous)).toMatchObject([{ kind: 'labor', description: 'Install', quantity: '6', unitPrice: '55' }])
  })

  it('adds up in cents and rounds tax like the server', () => {
    const items = [
      { quantity: '100', unitPrice: '7.50' },
      { quantity: '6', unitPrice: '55' },
      { quantity: '', unitPrice: '10' }, // not filled in yet: left out
    ]
    expect(totals(items, '6')).toEqual({ subtotal: 1080, tax: 64.8, total: 1144.8 })
    expect(totals([{ quantity: '3', unitPrice: '0.1' }], '0').subtotal).toBe(0.3)
    expect(lineAmount({ quantity: '', unitPrice: '1' })).toBeNull()
  })

  it('sends only the fields the server reads', () => {
    const payload = toPayload({ items: [{ key: 7, kind: 'labor', description: 'Install', quantity: '6', unit: 'hour', unitPrice: '55' }], taxRate: '6', message: 'Hi', validUntil: '' })
    expect(payload.items).toEqual([{ kind: 'labor', description: 'Install', quantity: '6', unit: 'hour', unitPrice: '55' }])
  })
})
