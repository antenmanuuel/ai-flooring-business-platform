import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../api/client'
import { renderPage, testClient } from '../test/renderPage'
import ClientProject from './ClientProject'

vi.mock('../api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const request = {
  id: 1002, status: 'quoted', createdAt: '2026-11-21T15:00:00Z', serviceAddress: '4521 Woodward Ave', preferredDate: null,
  budget: null, notes: null, declineReason: null, totalArea: 100, photos: [],
  rooms: [{ id: 1, name: 'Kitchen', productName: 'Natural White Oak', unitPrice: 7.5, pricingUnit: 'sq ft', area: 100, length: null, width: null, currentFlooring: null, removeExisting: false, pattern: 'Straight' }],
}
const quote = (fields) => ({
  id: 9, version: 1, status: 'sent', message: 'Thanks!', validUntil: '2026-12-31', taxRate: 6, subtotal: 1080, tax: 64.8, total: 1144.8,
  responseMessage: null, createdAt: '2026-11-22T15:00:00Z',
  items: [{ kind: 'labor', description: 'Installation', quantity: 6, unit: 'hour', unitPrice: 55, amount: 330 }],
  ...fields,
})
const project = (fields) => ({ request, quotes: [quote()], order: null, invoice: null, messages: [], ...fields })
const renderProject = () => renderPage(<ClientProject />, { path: '/client/requests/:id', route: '/client/requests/1002', client: testClient })

describe('ClientProject', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: project() })
    api.post.mockResolvedValue({})
  })

  it('shows the quote and accepts it', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderProject()
    expect(await screen.findByText('Your quote is ready. Look it over below, then accept it, ask for changes, or decline.')).toBeInTheDocument()
    expect(screen.getByText('$1,144.80')).toBeInTheDocument()
    expect(screen.getByText('Waiting for your answer')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Accept quote' }))
    expect(window.confirm).toHaveBeenCalledWith('Accept this quote for $1,144.80?')
    expect(api.post).toHaveBeenCalledWith('/client/requests/1002/answer', { quoteId: 9, action: 'accept', message: '' })
    expect(await screen.findByRole('status')).toHaveTextContent('Thank you! Anna has been told')
  })

  it('asks for changes with a message', async () => {
    renderProject()
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for changes' }))
    await userEvent.type(screen.getByLabelText('What would you like changed?'), 'Skip the hallway')
    await userEvent.click(screen.getByRole('button', { name: 'Send to Anna' }))
    expect(api.post).toHaveBeenCalledWith('/client/requests/1002/answer', {
      quoteId: 9,
      action: 'counter',
      message: 'Skip the hallway',
    })
  })

  it('shows the installation date and the invoice with payments', async () => {
    api.get.mockResolvedValue({
      data: project({
        request: { ...request, status: 'accepted' },
        quotes: [quote({ status: 'accepted' })],
        order: { id: 3001, status: 'scheduled', installDate: '2026-12-10' },
        invoice: { id: 5001, requestId: 1002, createdAt: '2026-12-01T15:00:00Z', status: 'partial', amount: 1144.8, paid: 500, balance: 644.8, dueDate: '2026-12-31', overdue: false,
          payments: [{ id: 1, amount: 500, method: 'check', paidOn: '2026-12-01' }] },
      }),
    })
    renderProject()
    expect(await screen.findByText('Your installation is scheduled for Dec 10, 2026.')).toBeInTheDocument()
    expect(screen.getByText('Invoice INV-5001')).toBeInTheDocument()
    expect(screen.getByText('$644.80')).toBeInTheDocument()
    expect(screen.getByText('Dec 1, 2026 · Check')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept quote' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel request' })).not.toBeInTheDocument()
  })

  it('links to changing the request and cancels while waiting for a quote', async () => {
    api.get.mockResolvedValue({ data: project({ request: { ...request, status: 'pending' }, quotes: [] }) })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderProject()
    expect(await screen.findByRole('link', { name: 'Change request' })).toHaveAttribute('href', '/client/requests/1002/edit')

    await userEvent.click(screen.getByRole('button', { name: 'Cancel request' }))
    expect(api.post).toHaveBeenCalledWith('/client/requests/1002/cancel')
  })

  it('shows the messages, marks Anna\'s as read and sends a new one', async () => {
    const fromAnna = { id: 1, author: 'admin', body: 'When can I measure?', createdAt: '2026-11-22T16:00:00Z', readAt: null }
    api.get.mockResolvedValue({ data: project({ messages: [fromAnna] }) })
    const mine = { id: 2, author: 'client', body: 'Friday works', createdAt: '2026-11-22T17:00:00Z', readAt: null }
    api.post.mockResolvedValue({ data: { messages: [fromAnna, mine] } })
    renderProject()
    expect(await screen.findByText('When can I measure?')).toBeInTheDocument()
    expect(api.post).toHaveBeenCalledWith('/client/requests/1002/messages/read')

    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(screen.getByText('Write a message first.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('New message'), 'Friday works')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(api.post).toHaveBeenCalledWith('/client/requests/1002/messages', { body: 'Friday works' })
    expect(await screen.findByText('Friday works')).toBeInTheDocument()
    expect(screen.getByLabelText('New message')).toHaveValue('')
  })

  it('prints the quote with the letterhead', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    renderProject()
    await userEvent.click(await screen.findByRole('button', { name: 'Print quote' }))
    expect(print).toHaveBeenCalled()
    const printed = document.querySelector('.print-document')
    expect(printed).toHaveTextContent('Anna Flooring')
    expect(printed).toHaveTextContent('Prepared for')
    expect(printed).toHaveTextContent('Project address: 4521 Woodward Ave')
    expect(printed).toHaveTextContent('$1,144.80')
    window.dispatchEvent(new Event('afterprint'))
    expect(await screen.findByRole('button', { name: 'Print quote' })).toBeInTheDocument()
    await vi.waitFor(() => expect(document.querySelector('.print-document')).toBeNull())
  })

  it('offers only changes or decline for an expired quote', async () => {
    api.get.mockResolvedValue({ data: project({ quotes: [quote({ validUntil: '2020-01-31' })] }) })
    renderProject()
    expect(await screen.findByText('Expired on Jan 31, 2020.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept quote' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ask for an updated quote' }))
    await userEvent.type(screen.getByLabelText('What would you like changed?'), 'New prices please')
    // Switching to decline starts a fresh message, so the request isn't sent as a decline reason.
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }))
    expect(screen.getByLabelText('Reason (optional)')).toHaveValue('')
  })

  it("shows Anna's reason when she declined", async () => {
    api.get.mockResolvedValue({ data: project({ request: { ...request, status: 'rejected', declineReason: 'Outside our area.' }, quotes: [] }) })
    renderProject()
    expect(await screen.findByText("Anna isn't able to take on this request: “Outside our area.”")).toBeInTheDocument()
  })
})
