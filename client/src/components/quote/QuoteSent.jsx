import { Link } from 'react-router'
import SiteHeader from '../SiteHeader'

// Shown instead of the form once the quote request is saved.
function QuoteSent({ requestId, firstName }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-10 pb-20 sm:px-6">
        <div role="status" className="rounded-lg border border-line bg-white/60 p-8">
          <p className="text-xs font-semibold tracking-wide text-copper uppercase">R-{requestId}</p>
          <h1 className="mt-2 font-serif text-3xl font-medium tracking-tight">Quote requested</h1>
          <p className="mt-3 leading-relaxed text-muted">
            Thanks, {firstName}. Your request is currently being reviewed by Anna. She&apos;ll send you an itemized quote,
            and you&apos;ll see it on your dashboard.
          </p>
          <Link
            to="/client"
            className="mt-8 inline-block rounded-md bg-espresso px-5 py-3 text-sm font-medium text-white hover:bg-espresso-dark"
          >
            Back to my dashboard
          </Link>
        </div>
      </main>
    </div>
  )
}

export default QuoteSent
