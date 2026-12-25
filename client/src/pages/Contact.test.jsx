import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../api/client'
import { renderPage, testClient } from '../test/renderPage'
import Contact from './Contact'

vi.mock('../api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const renderContact = (client = null) => renderPage(<Contact />, { path: '/contact', client })

describe('Contact', () => {
  beforeEach(() => {
    api.post.mockResolvedValue({ data: { message: 'Thanks! Anna will get back to you within one business day.' } })
  })

  it('checks the form, then sends the message', async () => {
    renderContact()
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(screen.getByText('Name is required.')).toBeInTheDocument()
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()
    expect(screen.getByText('Message is required.')).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText('Name'), 'Pat')
    await userEvent.type(screen.getByLabelText('Email'), 'pat@example.com')
    await userEvent.type(screen.getByLabelText('Message'), 'Do you install in Toledo?')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(api.post).toHaveBeenCalledWith('/contact', {
      name: 'Pat',
      email: 'pat@example.com',
      phone: '',
      message: 'Do you install in Toledo?',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Anna will get back to you within one business day.')
  })

  it("fills in a logged-in client's name and email", () => {
    renderContact(testClient)
    expect(screen.getByLabelText('Name')).toHaveValue('John Doe')
    expect(screen.getByLabelText('Email')).toHaveValue('john@demo.com')
  })

  it('shows the server error when sending too often', async () => {
    api.post.mockRejectedValue({ response: { status: 429, data: { error: "You've sent several messages already. Please wait a few minutes, or call Anna." } } })
    renderContact(testClient)
    await userEvent.type(screen.getByLabelText('Message'), 'Hello')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('sent several messages already')
  })
})
