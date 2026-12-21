import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import Orders from './Orders'

vi.mock('../../api/client', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }))

const order = { id: 3001, requestId: 1002, status: 'unscheduled', installDate: null, notes: null, total: 1144.8, clientName: 'John Doe', serviceAddress: '4521 Woodward Ave', invoiceId: null }

describe('Orders', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: { orders: [order] } })
  })

  it('schedules an order by picking a date (only the change is sent)', async () => {
    api.patch.mockResolvedValue({ data: { order: { ...order, status: 'scheduled', installDate: '2026-12-10' } } })
    renderPage(<Orders />, { path: '/admin/orders', client: testAdmin })
    const card = await screen.findByRole('article', { name: 'Order O-3001' })
    await userEvent.click(within(card).getByRole('button', { name: 'Manage' }))
    await userEvent.type(within(card).getByLabelText('Installation date'), '2026-12-10')
    await userEvent.click(within(card).getByRole('button', { name: 'Save order' }))
    expect(api.patch).toHaveBeenCalledWith('/admin/orders/3001', { installDate: '2026-12-10' })
    expect(await within(card).findByRole('status')).toHaveTextContent('The client has been emailed their installation date.')
    expect(within(card).getByText('Dec 10, 2026')).toBeInTheDocument() // the header shows the new date
  })

  it('creates the invoice for the order', async () => {
    api.post.mockResolvedValue({ data: { id: 5001 } })
    renderPage(<Orders />, { path: '/admin/orders', client: testAdmin })
    const card = await screen.findByRole('article', { name: 'Order O-3001' })
    await userEvent.click(within(card).getByRole('button', { name: 'Manage' }))
    await userEvent.click(within(card).getByRole('button', { name: 'Create invoice for $1,144.80' }))
    expect(api.post).toHaveBeenCalledWith('/admin/orders/3001/invoice', { dueDate: '' })
    expect(await within(card).findByRole('link', { name: 'INV-5001' })).toHaveAttribute('href', '/admin/bills/5001')
  })
})
