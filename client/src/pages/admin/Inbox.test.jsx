import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import Inbox from './Inbox'

vi.mock('../../api/client', () => ({ default: { get: vi.fn(), patch: vi.fn() } }))

const message = (fields) => ({
  id: 1, name: 'Pat', email: 'pat@example.com', phone: null, body: 'Do you install in Toledo?',
  createdAt: '2026-11-22T15:00:00Z', handledAt: null, ...fields,
})

describe('Inbox', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({
      data: { messages: [message(), message({ id: 2, name: 'Sam', body: 'Old question', handledAt: '2026-11-20T15:00:00Z' })] },
    })
  })

  it('shows waiting messages and marks one handled', async () => {
    api.patch.mockResolvedValue({ data: { messages: [message({ handledAt: '2026-11-23T15:00:00Z' })] } })
    renderPage(<Inbox />, { path: '/admin/inbox', client: testAdmin })
    expect(await screen.findByText('Do you install in Toledo?')).toBeInTheDocument()
    expect(screen.getByText('1 waiting for an answer')).toBeInTheDocument()
    expect(screen.queryByText('Old question')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'pat@example.com' })).toHaveAttribute('href', expect.stringContaining('mailto:pat@example.com'))

    await userEvent.click(screen.getByRole('button', { name: 'Mark handled' }))
    expect(api.patch).toHaveBeenCalledWith('/admin/inbox/1', { handled: true })
    expect(await screen.findByText('Nothing waiting.')).toBeInTheDocument()
  })

  it('shows handled messages when asked', async () => {
    renderPage(<Inbox />, { path: '/admin/inbox', client: testAdmin })
    await userEvent.click(await screen.findByLabelText('Show handled'))
    expect(screen.getByText('Old question')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark as waiting' })).toBeInTheDocument()
  })
})
