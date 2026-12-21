import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import ClientDetail from './ClientDetail'

vi.mock('../../api/client', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))

const client = { id: 5, firstName: 'John', lastName: 'Doe', email: 'john@demo.com', phone: '(313) 555-0187', address: '4521 Woodward Ave', city: 'Detroit', state: 'MI', zipCode: '48201', country: 'USA', status: 'active', createdAt: '2026-11-01T12:00:00Z' }
const renderDetail = () => renderPage(<ClientDetail />, { path: '/admin/clients/:id', route: '/admin/clients/5', client: testAdmin })

describe('ClientDetail', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: { client, requests: [{ id: 1002, status: 'quoted', roomNames: 'Kitchen', totalArea: 100, createdAt: '2026-11-21T15:00:00Z' }] } })
  })

  it('edits contact details', async () => {
    api.put.mockResolvedValue({ data: { client: { ...client, city: 'Troy' } } })
    renderDetail()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    const city = screen.getByLabelText('City')
    await userEvent.clear(city)
    await userEvent.type(city, 'Troy')
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }))
    expect(api.put).toHaveBeenCalledWith('/admin/clients/5', expect.objectContaining({ city: 'Troy', email: 'john@demo.com' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Contact details saved.')
    expect(screen.getByText(/Troy, MI 48201/)).toBeInTheDocument()
  })

  it("shows the server's field errors when an edit is invalid", async () => {
    api.put.mockRejectedValue({ response: { data: { error: 'Another account already uses this email.', fields: { email: 'Another account already uses this email.' } } } })
    renderDetail()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findAllByText('Another account already uses this email.')).toHaveLength(2)
  })

  it('emails a password reset link', async () => {
    api.post.mockResolvedValue({ data: { message: "We've emailed john@demo.com a link to choose a new password. It works for 30 minutes." } })
    renderDetail()
    await userEvent.click(await screen.findByRole('button', { name: 'Send password reset link' }))
    expect(api.post).toHaveBeenCalledWith('/admin/clients/5/password-reset')
    expect(await screen.findByRole('status')).toHaveTextContent("We've emailed john@demo.com a link")
  })

  it("links each request to its page", async () => {
    renderDetail()
    expect(await screen.findByRole('link', { name: 'R-1002' })).toHaveAttribute('href', '/admin/requests/1002')
  })
})
