import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import Overview from './Overview'

vi.mock('../../api/client', () => ({ default: { get: vi.fn() } }))

describe('Overview', () => {
  it('shows the counts and what needs attention', async () => {
    api.get.mockResolvedValue({
      data: {
        greeting: 'Good morning',
        firstName: 'Anna',
        stats: { newRequests: 3, openQuotes: 1, activeOrders: 4, unpaidBills: 4 },
        pendingSignups: [{ id: 21, firstName: 'Kevin', lastName: "O'Brien" }],
        newRequests: [{ id: 1017, firstName: 'Thomas', lastName: 'Anderson' }],
        unreadMessages: [{ requestId: 1004, firstName: 'Maria', lastName: 'Garcia', count: 2 }],
        contactMessages: [{ id: 7, name: 'Pat', email: 'pat@example.com', body: 'Hi' }],
      },
    })
    renderPage(<Overview />, { path: '/admin', client: testAdmin })
    expect(await screen.findByText('Good morning, Anna')).toBeInTheDocument()
    // Unpaid bills is a number of invoices, not dollars.
    expect(screen.getByText('Unpaid bills').nextSibling).toHaveTextContent(/^4$/)
    expect(screen.getByText('Active orders').nextSibling).toHaveTextContent(/^4$/)
    expect(screen.getByText('Thomas Anderson requested a quote (R-1017)')).toBeInTheDocument()
    expect(screen.getByText("Kevin O'Brien signed up and is waiting for approval")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Maria Garcia sent 2 messages about R-1004' })).toHaveAttribute('href', '/admin/requests/1004')
    expect(screen.getByRole('link', { name: 'Pat wrote from the contact form' })).toHaveAttribute('href', '/admin/inbox')
  })
})
