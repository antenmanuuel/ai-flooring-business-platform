import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../api/client'
import { renderPage } from '../test/renderPage'
import ForgotPassword from './ForgotPassword'

vi.mock('../api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const SENT = "If an account uses that email, we've sent it a link to reset the password. The link works for 30 minutes."

describe('ForgotPassword', () => {
  beforeEach(() => {
    api.post.mockReset()
    api.post.mockResolvedValue({ data: { message: SENT } })
  })

  it('asks for a link and shows the same answer whatever the email', async () => {
    renderPage(<ForgotPassword />, { path: '/forgot-password' })
    await userEvent.type(screen.getByLabelText('Email'), ' jane@example.com ')
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))

    expect(await screen.findByRole('status')).toHaveTextContent(SENT)
    expect(api.post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'jane@example.com' })
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })

  it('checks the email before sending', async () => {
    renderPage(<ForgotPassword />, { path: '/forgot-password' })
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(screen.getByText('Email is required.')).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  it("shows the server's message, e.g. after too many requests", async () => {
    api.post.mockRejectedValue({ response: { status: 429, data: { error: 'Too many failed attempts. Please try again in 15 minutes.' } } })
    renderPage(<ForgotPassword />, { path: '/forgot-password' })
    await userEvent.type(screen.getByLabelText('Email'), 'jane@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed attempts')
  })
})
