import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import NewClient from './NewClient'
import NewClientRequest from './NewClientRequest'

vi.mock('../../api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const walt = { id: 30, firstName: 'Walt', lastName: 'Kowalski', email: 'walt@example.com', address: '1 Main St', city: 'Detroit', state: 'MI', zipCode: '48201', status: 'active' }

describe('NewClient', () => {
  beforeEach(() => {
    api.post.mockResolvedValue({ data: { client: walt } })
  })

  it('adds a client, emails them a link and opens their page', async () => {
    renderPage(<NewClient />, { path: '/admin/clients/new', client: testAdmin })
    await userEvent.type(screen.getByLabelText('First name'), 'Walt')
    await userEvent.type(screen.getByLabelText('Email'), 'walt@example.com')
    expect(screen.getByLabelText(/Email them a link/)).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Add client' }))
    expect(api.post).toHaveBeenCalledWith('/admin/clients', expect.objectContaining({ firstName: 'Walt', email: 'walt@example.com', sendInvite: true }))
    expect(await screen.findByTestId('current-path')).toHaveTextContent('/admin/clients/30')
  })

  it('can skip the email', async () => {
    renderPage(<NewClient />, { path: '/admin/clients/new', client: testAdmin })
    await userEvent.click(screen.getByLabelText(/Email them a link/))
    await userEvent.click(screen.getByRole('button', { name: 'Add client' }))
    expect(api.post).toHaveBeenCalledWith('/admin/clients', expect.objectContaining({ sendInvite: false }))
  })
})

describe('NewClientRequest', () => {
  it("starts from the client's address and saves the request for them", async () => {
    const products = [{ productId: 2, name: 'White Oak', category: 'Hardwood', unitPrice: 7.5, pricingUnit: 'sq ft', coveragePerBox: null }]
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/products' ? products : { client: walt, requests: [] } }))
    api.post.mockResolvedValue({ data: { id: 1020 } })
    renderPage(<NewClientRequest />, { path: '/admin/clients/:id/request', route: '/admin/clients/30/request', client: testAdmin })

    expect(await screen.findByText('New request for Walt Kowalski')).toBeInTheDocument()
    expect(screen.getByLabelText('Service address')).toHaveValue('1 Main St, Detroit, MI 48201')
    await screen.findByRole('option', { name: /White Oak/ })
    await userEvent.type(screen.getByLabelText('Room name'), 'Garage')
    await userEvent.selectOptions(screen.getByLabelText('Flooring product'), '2')
    await userEvent.type(screen.getByLabelText('Or total area (sq ft)'), '400')
    await userEvent.click(screen.getByRole('button', { name: 'Save request' }))

    expect(api.post.mock.calls[0][0]).toBe('/admin/clients/30/requests')
    expect(JSON.parse(api.post.mock.calls[0][1].get('data')).rooms[0]).toMatchObject({ name: 'Garage', area: '400' })
    expect(await screen.findByTestId('current-path')).toHaveTextContent('/admin/requests/1020')
  })
})
