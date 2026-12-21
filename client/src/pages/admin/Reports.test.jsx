import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import Reports from './Reports'

vi.mock('../../api/client', () => ({ default: { get: vi.fn() } }))

const report = {
  from: '2026-10-01',
  to: '2026-12-31',
  totals: { requests: 7, quotesSent: 5, accepted: 3, declined: 1, acceptanceRate: 75, averageAcceptedQuote: 2400, invoiced: 7200, received: 5000, outstanding: 2200 },
  monthly: [
    { month: '2026-10', requests: 2, invoiced: 0, received: 0 },
    { month: '2026-11', requests: 4, invoiced: 7200, received: 5000 },
    { month: '2026-12', requests: 1, invoiced: 0, received: 0 },
  ],
  topProducts: [{ name: 'Natural White Oak', rooms: 4, area: 980 }],
  ordersByStatus: { unscheduled: 1, scheduled: 1, in_progress: 0, completed: 1, canceled: 0 },
}

describe('Reports', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: report })
  })

  it('shows the headline numbers, months, products and orders', async () => {
    renderPage(<Reports />, { path: '/admin/reports', client: testAdmin })
    expect(await screen.findByText('75%')).toBeInTheDocument()
    expect(screen.getByText('3 accepted, 1 declined')).toBeInTheDocument()
    expect(screen.getByText('$2,200.00')).toBeInTheDocument()
    expect(screen.getByTitle('Nov 2026: $5,000.00 received')).toBeInTheDocument()
    expect(screen.getByText('980 sq ft')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/admin/reports?months=12')
  })

  it('changes the time range', async () => {
    renderPage(<Reports />, { path: '/admin/reports', client: testAdmin })
    await screen.findByText('75%')
    await userEvent.click(screen.getByRole('button', { name: '3 months' }))
    expect(api.get).toHaveBeenLastCalledWith('/admin/reports?months=3')
    expect(screen.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true')
  })
})
