import { useState } from 'react'
import { Link } from 'react-router'
import api from '../api/client'
import { business } from '../business'
import FormField from '../components/FormField'
import SiteHeader from '../components/SiteHeader'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// "Forgot password?": the client enters their email and is sent a reset link (POST /auth/forgot-password).
// The server gives the same answer whether or not the email has an account.
function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [touched, setTouched] = useState(false)
  const [serverError, setServerError] = useState('')
  const [sentMessage, setSentMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const emailError = !email.trim()
    ? 'Email is required.'
    : !EMAIL_PATTERN.test(email.trim())
      ? 'Enter a valid email address.'
      : undefined

  async function handleSubmit(event) {
    event.preventDefault()
    setTouched(true)
    setServerError('')
    if (emailError) return

    setSubmitting(true)
    try {
      const { data } = await api.post('/auth/forgot-password', { email: email.trim() })
      setSentMessage(data.message)
    } catch (err) {
      const body = err.response?.data
      setServerError(body?.fields?.email || body?.error || 'Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-10">
        <div className="w-full max-w-md rounded-lg border border-line bg-[#fffcf7] p-6 shadow-sm sm:p-10">
          <h1 className="font-serif text-3xl font-medium tracking-tight">Forgot your password?</h1>

          {sentMessage ? (
            <>
              <p role="status" className="mt-6 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
                {sentMessage}
              </p>
              <p className="mt-4 text-sm text-muted">
                No email? Check your spam folder, or call us at {business.phone}.
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted">Enter the email you registered with and we'll send you a link to choose a new one.</p>

              {serverError && (
                <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {serverError}
                </p>
              )}

              <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
                <FormField
                  label="Email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="jane@example.com"
                  value={email}
                  error={touched ? emailError : undefined}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    setServerError('')
                  }}
                  onBlur={(e) => e.target.value && setTouched(true)}
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-md bg-espresso px-4 py-3 text-sm font-medium text-white hover:bg-espresso-dark disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {submitting ? 'Sending…' : 'Send reset link'}
                </button>
              </form>
            </>
          )}

          <p className="mt-6 text-center text-sm text-muted">
            Remembered it?{' '}
            <Link to="/login" className="font-medium text-ink underline underline-offset-4 hover:text-copper">
              Log in
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}

export default ForgotPassword
