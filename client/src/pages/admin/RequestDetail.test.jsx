import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import RequestDetail from './RequestDetail'

vi.mock('../../api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const request = {
  id: 1002,
  status: 'pending',
  createdAt: '2026-11-21T15:00:00Z',
  serviceAddress: '4521 Woodward Ave',
  preferredDate: null,
  budget: 4500,
  notes: null,
  declineReason: null,
  client: { id: 5, firstName: 'John', lastName: 'Doe', email: 'john@demo.com', phone: '(313) 555-0187' },
  totalArea: 100,
  rooms: [{ id: 1, name: 'Kitchen', productName: 'Natural White Oak', unitPrice: 7.5, pricingUnit: 'sq ft', area: 100, length: null, width: null, currentFlooring: null, removeExisting: false, pattern: 'Straight' }],
  photos: [],
}
const sentQuote = {
  id: 9, version: 1, status: 'sent', message: null, validUntil: null, taxRate: 6, subtotal: 1080, tax: 64.8, total: 1144.8,
  responseMessage: null, createdAt: '2026-11-22T15:00:00Z',
  items: [{ kind: 'material', description: 'Natural White Oak for Kitchen', quantity: 110, unit: 'sq ft', unitPrice: 7.5, amount: 825 }],
}

const renderDetail = () => renderPage(<RequestDetail />, { path: '/admin/requests/:id', route: '/admin/requests/1002', client: testAdmin })

describe('RequestDetail', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: { request, quotes: [], order: null, invoice: null, messages: [] } })
    api.post.mockResolvedValue({ data: { id: 9 } })
  })

  it("writes a quote from the client's rooms and sends it", async () => {
    renderDetail()
    await userEvent.click(await screen.findByRole('button', { name: 'Write quote' }))
    const builder = screen.getByRole('form', { name: 'Quote builder' })
    expect(within(builder).getByLabelText('Line 1 quantity')).toHaveValue(110) // 100 sq ft + 10%
    await userEvent.type(within(builder).getByLabelText('Line 2 unit price'), '3')
    // 110 x 7.50 + 100 x 3 = 1125, plus 6% tax
    expect(screen.getByTestId('quote-total')).toHaveTextContent('$1,192.50')

    api.get.mockResolvedValueOnce({ data: { request: { ...request, status: 'quoted' }, quotes: [sentQuote], order: null, invoice: null, messages: [] } })
    await userEvent.click(within(builder).getByRole('button', { name: 'Send quote' }))
    const [url, payload] = api.post.mock.calls[0]
    expect(url).toBe('/admin/requests/1002/quotes')
    expect(payload.taxRate).toBe('6')
    expect(payload.items[1]).toEqual({ kind: 'labor', description: 'Installation, Kitchen', quantity: '100', unit: 'sq ft', unitPrice: '3' })
    expect(await screen.findByRole('status')).toHaveTextContent('Quote sent. John has been emailed.')
    expect(screen.getByRole('article', { name: 'Quote version 1' })).toHaveTextContent('Waiting for the client')
  })

  it("shows the server's message under the line it's about", async () => {
    api.post.mockRejectedValueOnce({ response: { data: { error: 'Please fix the highlighted fields.', fields: { 'items.1.unitPrice': 'Unit price is required.' } } } })
    renderDetail()
    await userEvent.click(await screen.findByRole('button', { name: 'Write quote' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send quote' }))
    expect(await screen.findByText('Unit price is required.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Please fix the highlighted fields.')
  })

  it('declines with a reason', async () => {
    api.post.mockResolvedValueOnce({})
    renderDetail()
    await userEvent.click(await screen.findByRole('button', { name: 'Decline request' }))
    await userEvent.type(screen.getByLabelText('Reason for the client (optional)'), 'Outside our area')
    await userEvent.click(screen.getByRole('button', { name: 'Decline and email the client' }))
    expect(api.post).toHaveBeenCalledWith('/admin/requests/1002/decline', { reason: 'Outside our area' })
  })

  it('links to the order and invoice once they exist, with no quote actions', async () => {
    api.get.mockResolvedValue({
      data: {
        request: { ...request, status: 'accepted' },
        quotes: [{ ...sentQuote, status: 'accepted' }],
        order: { id: 3001, status: 'scheduled', installDate: '2026-12-10' },
        invoice: { id: 5001, status: 'partial', amount: 1144.8, paid: 500 },
        messages: [],
      },
    })
    renderDetail()
    expect(await screen.findByText('Order O-3001')).toBeInTheDocument()
    expect(screen.getByText('Installation Dec 10, 2026')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the invoice' })).toHaveAttribute('href', '/admin/bills/5001')
    expect(screen.queryByRole('button', { name: /(Write|Revise) quote/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Print quote' })).toBeInTheDocument()
  })

  it("marks the client's messages read and replies", async () => {
    const fromJohn = { id: 1, author: 'client', body: 'Can you do Friday?', createdAt: '2026-11-22T16:00:00Z', readAt: null }
    const reply = { id: 2, author: 'admin', body: 'Friday is fine.', createdAt: '2026-11-22T17:00:00Z', readAt: null }
    api.get.mockResolvedValue({ data: { request, quotes: [], order: null, invoice: null, messages: [fromJohn] } })
    api.post.mockResolvedValue({ data: { messages: [fromJohn, reply] } })
    renderDetail()
    expect(await screen.findByText('Can you do Friday?')).toBeInTheDocument()
    expect(screen.getByText(/^John ·/)).toBeInTheDocument()
    expect(api.post).toHaveBeenCalledWith('/admin/requests/1002/messages/read')

    await userEvent.type(screen.getByLabelText('New message'), 'Friday is fine.')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(api.post).toHaveBeenCalledWith('/admin/requests/1002/messages', { body: 'Friday is fine.' })
    expect(await screen.findByText('Friday is fine.')).toBeInTheDocument()
  })
})
