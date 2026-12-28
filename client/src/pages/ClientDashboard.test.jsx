import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../api/client'
import { renderPage, testClient } from '../test/renderPage'
import ClientDashboard from './ClientDashboard'

vi.mock('../api/client', () => ({ default: { get: vi.fn() } }))

const base = { createdAt: '2026-11-01T12:00:00Z', roomCount: 1, totalArea: 200, openQuoteTotal: null, orderId: null, orderStatus: null, installDate: null, invoiceId: null, balanceDue: null, invoiceDueDate: null }
const requests = [
  { ...base, id: 1015, status: 'quoted', roomNames: 'Basement', openQuoteTotal: 5228.06 },
  { ...base, id: 1016, status: 'quoted', roomNames: 'Porch', openQuoteTotal: 900, openQuoteValidUntil: '2020-01-31' },
  { ...base, id: 1012, status: 'accepted', roomNames: 'Primary bedroom', orderId: 3005, orderStatus: 'scheduled', installDate: '2026-12-03', invoiceId: 5007, balanceDue: 2049.51, invoiceDueDate: '2026-12-17' },
  { ...base, id: 1007, status: 'accepted', roomNames: 'Bedrooms', orderId: 3002, orderStatus: 'completed', installDate: '2026-09-03', invoiceId: 5005, balanceDue: 2927.19, invoiceDueDate: '2026-10-05' },
  { ...base, id: 1005, status: 'accepted', roomNames: 'Living room, Hallway', orderId: 3001, orderStatus: 'completed', invoiceId: 5003, balanceDue: 0 },
  { ...base, id: 1018, status: 'pending', roomNames: 'Laundry room', unreadMessages: 2 },
]

describe('ClientDashboard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-23T12:00:00'))
    api.get.mockResolvedValue({ data: { requests } })
  })
  afterEach(() => vi.useRealTimers())

  const renderDashboard = () => renderPage(<ClientDashboard />, { path: '/client', client: testClient })
  const stat = (label) => screen.getByText(label).nextSibling

  it('works out the numbers from the projects', async () => {
    renderDashboard()
    await screen.findByText('Basement')
    expect(stat('Quotes to review')).toHaveTextContent(/^1$/)
    expect(stat('Upcoming installations')).toHaveTextContent(/^1$/)
    expect(stat('Balance due')).toHaveTextContent('$4,976.70')
    expect(stat('Completed projects')).toHaveTextContent(/^2$/)
  })

  it('lists what needs attention: the quote, money due (overdue in red), an installation coming up', async () => {
    renderDashboard()
    await screen.findByText('Basement')
    expect(screen.getByText('Your quote for Basement is ready: $5,228.06')).toBeInTheDocument()
    expect(screen.getByText('$2,927.19 left to pay for Bedrooms, was due Oct 5, 2026')).toBeInTheDocument()
    expect(screen.getByText('Overdue')).toHaveClass('text-red-700')
    expect(screen.getByText('$2,049.51 left to pay for Primary bedroom, due Dec 17, 2026')).toBeInTheDocument()
    expect(screen.getByText('Installation of your Primary bedroom on Dec 3, 2026')).toBeInTheDocument()
    expect(screen.getByText('Anna sent 2 messages about your Laundry room')).toBeInTheDocument()
    expect(screen.getByText('Your quote for Porch has expired. Ask Anna for an updated one.')).toBeInTheDocument()
    expect(screen.queryByText(/Your quote for Porch is ready/)).not.toBeInTheDocument()
  })

  it('shows orders and bills in their tabs, and filters completed projects', async () => {
    renderDashboard()
    await screen.findByText('Basement')
    await userEvent.click(screen.getByRole('tab', { name: 'Orders' }))
    const orders = screen.getByRole('tabpanel')
    expect(within(orders).getByRole('link', { name: 'O-3005' })).toHaveAttribute('href', '/client/requests/1012')
    expect(within(orders).getByText('Primary bedroom · Installation Dec 3, 2026')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Bills' }))
    expect(within(screen.getByRole('tabpanel')).getByText('$2,927.19 left to pay')).toBeInTheDocument()
    expect(within(screen.getByRole('tabpanel')).getByText('Paid')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Projects' }))
    await userEvent.selectOptions(screen.getByLabelText('Filter projects'), 'completed')
    expect(screen.getAllByRole('link', { name: /Bedrooms|Living room/ })).toHaveLength(2)
    expect(screen.queryByRole('link', { name: 'Basement' })).not.toBeInTheDocument()
  })

  it('says when there is nothing to do', async () => {
    api.get.mockResolvedValue({ data: { requests: [] } })
    renderDashboard()
    expect(await screen.findByText('Nothing needs your attention right now.')).toBeInTheDocument()
    expect(screen.getByText('No projects yet. Request a quote to start one.')).toBeInTheDocument()
  })
})
