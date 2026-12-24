import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import InvoiceDetail from './InvoiceDetail'

vi.mock('../../api/client', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }))

const invoice = { id: 5001, orderId: 3001, requestId: 1002, clientName: 'John Doe', amount: 1144.8, paid: 0, balance: 1144.8, status: 'unpaid', overdue: false, dueDate: null, createdAt: '2026-12-01T15:00:00Z', payments: [] }
const renderInvoice = () => renderPage(<InvoiceDetail />, { path: '/admin/bills/:id', route: '/admin/bills/5001', client: testAdmin })

describe('InvoiceDetail', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: { invoice } })
  })

  it('records a payment, starting from what is owed', async () => {
    const paid = { ...invoice, paid: 500, balance: 644.8, status: 'partial', payments: [{ id: 1, amount: 500, method: 'check', paidOn: '2026-12-01', note: 'Check 1042' }] }
    api.post.mockResolvedValue({ data: { invoice: paid } })
    renderInvoice()
    const amount = await screen.findByLabelText('Amount ($)')
    expect(amount).toHaveValue(1144.8)
    await userEvent.clear(amount)
    await userEvent.type(amount, '500')
    await userEvent.type(screen.getByLabelText('Note (optional)'), 'Check 1042')
    await userEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(api.post).toHaveBeenCalledWith('/admin/invoices/5001/payments', expect.objectContaining({ amount: '500', method: 'check', note: 'Check 1042' }))
    expect(await screen.findByText('Partly paid')).toBeInTheDocument()
    expect(screen.getByText('Check 1042')).toBeInTheDocument()
    // With a payment on it, it can't be voided.
    expect(screen.queryByRole('button', { name: 'Void invoice' })).not.toBeInTheDocument()
  })

  it("shows the server's message when a payment is too much", async () => {
    api.post.mockRejectedValue({ response: { data: { error: 'Please fix the highlighted fields.', fields: { amount: "That's more than the $1,144.80 still owed." } } } })
    renderInvoice()
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    expect(await screen.findByText("That's more than the $1,144.80 still owed.")).toBeInTheDocument()
  })

  it('voids an invoice without payments after confirming', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    api.post.mockResolvedValue({ data: { invoice: { ...invoice, status: 'void' } } })
    renderInvoice()
    await userEvent.click(await screen.findByRole('button', { name: 'Void invoice' }))
    expect(api.post).toHaveBeenCalledWith('/admin/invoices/5001/void')
    expect(await screen.findByText('Void')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Record a payment' })).not.toBeInTheDocument()
  })
})
