import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../api/client'
import { renderPage } from '../test/renderPage'
import ResetPassword from './ResetPassword'

vi.mock('../api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const TOKEN = 'a'.repeat(43)
const renderReset = (route = `/reset-password#token=${TOKEN}`) =>
  renderPage(<ResetPassword />, { path: '/reset-password', route })

async function choose(next = 'NewPassword456', confirm = next) {
  await userEvent.type(screen.getByLabelText('New password'), next)
  await userEvent.type(screen.getByLabelText('Confirm new password'), confirm)
  await userEvent.click(screen.getByRole('button', { name: 'Change password' }))
}

describe('ResetPassword', () => {
  beforeEach(() => {
    api.post.mockReset()
    api.post.mockResolvedValue({ status: 204 })
  })

  it('sets the new password with the token from the link', async () => {
    renderReset()
    await choose()

    expect(await screen.findByRole('status')).toHaveTextContent('Your password has been changed')
    expect(api.post).toHaveBeenCalledWith('/auth/reset-password', { token: TOKEN, newPassword: 'NewPassword456' })
    expect(screen.getByRole('link', { name: 'Log in with your new password' })).toHaveAttribute('href', '/login')
  })

  it('checks the passwords before sending', async () => {
    renderReset()
    await choose('short', 'different')
    expect(screen.getByText('Password must be at least 8 characters.')).toBeInTheDocument()
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  it('offers a new link when this one has expired', async () => {
    api.post.mockRejectedValue({
      response: { status: 400, data: { error: 'This reset link is invalid or has expired. Please ask for a new one.' } },
    })
    renderReset()
    await choose()
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid or has expired')
    expect(screen.getByRole('link', { name: 'Get a new link' })).toHaveAttribute('href', '/forgot-password')
  })

  it('explains a link without a token', () => {
    renderReset('/reset-password')
    expect(screen.getByRole('alert')).toHaveTextContent('This reset link is incomplete')
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument()
  })
})
