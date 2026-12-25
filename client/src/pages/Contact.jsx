import { useState } from 'react'
import api from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { business } from '../business'
import FormField from '../components/FormField'
import SiteFooter from '../components/SiteFooter'
import SiteHeader from '../components/SiteHeader'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMPTY = { name: '', email: '', phone: '', message: '' }

function check(form) {
  const errors = {}
  if (!form.name.trim()) errors.name = 'Name is required.'
  if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = 'Enter a valid email address.'
  if (!form.message.trim()) errors.message = 'Message is required.'
  return errors
}

// "Contact us": a question for Anna without an account (POST /api/contact). It lands in her inbox and email.
// A logged-in client starts with their name and email filled in.
function Contact() {
  const { client } = useAuth()
  const [form, setForm] = useState(() =>
    client ? { ...EMPTY, name: `${client.firstName} ${client.lastName}`, email: client.email } : EMPTY,
  )
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [sent, setSent] = useState('')
  const [sending, setSending] = useState(false)

  const set = (name) => (e) => {
    setForm({ ...form, [name]: e.target.value })
    setErrors({ ...errors, [name]: undefined })
    setFormError('')
  }

  async function submit(e) {
    e.preventDefault()
    const problems = check(form)
    setErrors(problems)
    if (Object.keys(problems).length > 0) return
    setSending(true)
    try {
      const { data } = await api.post('/contact', form)
      setSent(data.message)
      setForm(EMPTY)
    } catch (err) {
      const body = err.response?.data
      setErrors(body?.fields ?? {})
      setFormError(body?.error || 'Something went wrong. Please try again.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto grid w-full max-w-5xl flex-1 gap-10 px-4 pt-6 pb-20 sm:px-6 md:grid-cols-[1fr_1.4fr]">
        <section>
          <h1 className="font-serif text-4xl font-medium tracking-tight">Contact us</h1>
          <p className="mt-4 text-muted">
            Questions about flooring, timing or an estimate? Send a message and Anna will get back to you within one
            business day.
          </p>
          <dl className="mt-8 space-y-4 text-sm">
            <div>
              <dt className="text-muted">Phone</dt>
              <dd className="mt-1">
                <a href={business.phoneHref} className="hover:text-copper">
                  {business.phone}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-muted">Email</dt>
              <dd className="mt-1">
                <a href={`mailto:${business.email}`} className="hover:text-copper">
                  {business.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-muted">Service area</dt>
              <dd className="mt-1">{business.area}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-line bg-white/70 p-6 sm:p-8">
          {sent ? (
            <div role="status">
              <h2 className="font-serif text-2xl font-medium">Message sent</h2>
              <p className="mt-3">{sent}</p>
              <button type="button" onClick={() => setSent('')} className="mt-6 text-sm text-copper hover:underline">
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-5">
              <FormField label="Name" name="name" value={form.name} onChange={set('name')} error={errors.name} />
              <div className="grid gap-5 sm:grid-cols-2">
                <FormField label="Email" name="email" type="email" value={form.email} onChange={set('email')} error={errors.email} />
                <FormField label="Phone (optional)" name="phone" type="tel" value={form.phone} onChange={set('phone')} error={errors.phone} />
              </div>
              <div>
                <label htmlFor="message" className="block text-sm font-medium">
                  Message
                </label>
                <textarea
                  id="message"
                  rows={5}
                  maxLength={4000}
                  value={form.message}
                  onChange={set('message')}
                  aria-invalid={errors.message ? true : undefined}
                  className={`mt-2 block w-full rounded-md border bg-cream px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-copper/25 focus:outline-none ${errors.message ? 'border-red-400' : 'border-line focus:border-copper'}`}
                />
                {errors.message && <p className="mt-1.5 text-xs text-red-700">{errors.message}</p>}
              </div>
              {formError && (
                <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {formError}
                </p>
              )}
              <button
                type="submit"
                disabled={sending}
                className="w-full rounded-md bg-espresso px-5 py-3 text-sm font-medium text-white hover:bg-espresso-dark disabled:opacity-60"
              >
                {sending ? 'Sending…' : 'Send message'}
              </button>
            </form>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}

export default Contact
