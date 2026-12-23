import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../api/client'
import { renderPage, testClient } from '../test/renderPage'
import EditRequest from './EditRequest'

vi.mock('../api/client', () => ({ default: { get: vi.fn(), put: vi.fn() } }))

const products = [{ productId: 2, name: 'White Oak', category: 'Hardwood', unitPrice: 7.5, pricingUnit: 'sq ft', coveragePerBox: null }]
const request = {
  id: 1002, status: 'pending', serviceAddress: '4521 Woodward Ave', preferredDate: null, budget: 5000, notes: 'Gate code 1234',
  photos: ['/api/uploads/requests/a.jpg', '/api/uploads/requests/b.jpg'],
  rooms: [{ id: 1, name: 'Kitchen', productId: 2, area: 120, length: 12, width: 10, currentFlooring: 'Tile', removeExisting: true, pattern: 'Straight' }],
}

function mockApi(req = request) {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === '/products' ? products : { request: req } }))
}

const renderEdit = () =>
  renderPage(<EditRequest />, { path: '/client/requests/:id/edit', route: '/client/requests/1002/edit', client: testClient })

describe('EditRequest', () => {
  beforeEach(() => {
    mockApi()
    api.put.mockResolvedValue({})
  })

  it('starts from the request and saves the changes with the photos kept', async () => {
    renderEdit()
    expect(await screen.findByDisplayValue('Kitchen')).toBeInTheDocument()
    expect(screen.getByLabelText('Length (ft)')).toHaveValue(12)
    expect(screen.getByLabelText('Notes for Anna')).toHaveValue('Gate code 1234')
    expect(screen.getByText('2 of 5 added')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Remove saved photo 1' }))
    expect(screen.getByText('1 of 5 added')).toBeInTheDocument()
    await screen.findByRole('option', { name: /White Oak/ })
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    const [url, formData] = api.put.mock.calls[0]
    expect(url).toBe('/client/requests/1002')
    const data = JSON.parse(formData.get('data'))
    expect(data.keepPhotos).toEqual(['/api/uploads/requests/b.jpg'])
    expect(data.rooms[0]).toMatchObject({ name: 'Kitchen', productId: '2', length: '12', width: '10', area: '' })
    expect(await screen.findByTestId('current-path')).toHaveTextContent('/client/requests/1002')
  })

  it("explains why a quoted request can't be changed", async () => {
    mockApi({ ...request, status: 'quoted' })
    renderEdit()
    expect(await screen.findByText(/already sent a quote/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  })
})
