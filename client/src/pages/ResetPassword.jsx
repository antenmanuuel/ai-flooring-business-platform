import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import api from '../api/client'
import FormField from '../components/FormField'
import SiteHeader from '../components/SiteHeader'

const MIN_PASSWORD_LENGTH = 8
const EMPTY_FORM = { newPassword: '', confirmPassword: '' }

// Same rules as the server (PasswordRules).
function validate(form) {
  const errors = {}
  if (form.newPassword.length < MIN_PASSWORD_LENGTH) {
    errors.newPassword = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
  }
  if (form.confirmPassword !== form.newPassword) errors.confirmPassword = 'Passwords do not match.'
  return errors
}

function Card({ title, children }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-10">
        <div className="w-full max-w-md rounded-lg border border-line bg-[#fffcf7] p-6 shadow-sm sm:p-10">
          <h1 className="font-serif text-3xl font-medium tracking-tight">{title}</h1>
          {children}
        </div>
      </main>
    </div>
  )
}

const linkClass = 'font-medium text-ink underline underline-offset-4 hover:text-copper'

// Opened from the emailed link, /reset-password#token=... The token is in the fragment, which browsers
// don't send to servers; it's read once and then removed from the address bar.
function ResetPassword() {
  const location = useLocation()
  const navigate = useNavigate()
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token') || '')
  const [form, setForm] = useState(EMPTY_FORM)
  const [touched, setTouched] = useState({})
  const [serverErrors, setServerErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [done, setDone] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (location.hash) navigate('/reset-password', { replace: true })
  }, [location.hash, navigate])

  const clientErrors = validate(form)
  const errorFor = (name) => (touched[name] ? clientErrors[name] : undefined) || serverErrors[name]
  const passwordsMatch = form.confirmPassword.length > 0 && form.confirmPassword === form.newPassword

  if (!token) {
    return (
      <Card title="Reset your password">
        <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          This reset link is incomplete. Open the link from the email again, or ask for a new one.
        </p>
        <p className="mt-6 text-center text-sm">
          <Link to="/forgot-password" className={linkClass}>
            Get a new reset link
          </Link>
        </p>
      </Card>
    )
  }

  if (done) {
    return (
      <Card title="Password changed">
        <p role="status" className="mt-6 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Your password has been changed, and you've been logged out on every device.
        </p>
        <p className="mt-6 text-center text-sm">
          <Link to="/login" className={linkClass}>
            Log in with your new password
          </Link>
        </p>
      </Card>
    )
  }

  function handleChange(event) {
    const { name, value } = event.target
    setForm((prev) => ({ ...prev, [name]: value }))
    if (serverErrors[name]) setServerErrors((prev) => ({ ...prev, [name]: undefined }))
    setFormError('')
  }

  function handleBlur(event) {
    const { name, value } = event.target
    if (value) setTouched((prev) => ({ ...prev, [name]: true }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')
    setTouched({ newPassword: true, confirmPassword: true })
    if (Object.keys(clientErrors).length > 0) return

    setSubmitting(true)
    try {
      await api.post('/auth/reset-password', { token, newPassword: form.newPassword })
      setDone(true)
    } catch (err) {
      const body = err.response?.data
      setServerErrors(body?.fields ?? {})
      setFormError(body?.error || 'Something went wrong. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const expired = formError.includes('invalid or has expired')

  return (
    <Card title="Choose a new password">
      <p className="mt-2 text-sm text-muted">Changing your password logs you out on every device.</p>

      {formError && (
        <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {formError}
          {expired && (
            <>
              {' '}
              <Link to="/forgot-password" className={linkClass}>
                Get a new link
              </Link>
            </>
          )}
        </p>
      )}

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
        <FormField
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          value={form.newPassword}
          error={errorFor('newPassword')}
          onChange={handleChange}
          onBlur={handleBlur}
        />
        <FormField
          label="Confirm new password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          placeholder="Repeat your new password"
          value={form.confirmPassword}
          error={errorFor('confirmPassword')}
          hint={passwordsMatch ? 'Passwords match.' : undefined}
          onChange={handleChange}
          onBlur={handleBlur}
        />
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md bg-espresso px-4 py-3 text-sm font-medium text-white hover:bg-espresso-dark disabled:cursor-not-allowed disabled:opacity-70"
        >
          {submitting ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </Card>
  )
}

export default ResetPassword
