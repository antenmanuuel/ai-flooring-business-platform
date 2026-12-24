import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { business } from '../../business'

// A "Print" button for a quote or invoice. Printing renders a clean document (letterhead, who it's for, then
// `children`) outside the app, and the print styles in index.css hide the app, so only that document prints.
// recipient: { name, lines: [address lines] }.
function PrintButton({ label = 'Print', title, number, date, recipient, children }) {
  const [printing, setPrinting] = useState(false)

  useEffect(() => {
    if (!printing) return undefined
    const done = () => setPrinting(false)
    window.addEventListener('afterprint', done)
    window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [printing])

  return (
    <>
      <button
        type="button"
        onClick={() => setPrinting(true)}
        className="rounded-md border border-line bg-white px-3.5 py-2 text-sm hover:border-ink/30 print:hidden"
      >
        {label}
      </button>
      {printing &&
        createPortal(
          <div className="print-document mx-auto max-w-3xl bg-white p-10 font-sans text-ink">
            <header className="flex items-start justify-between border-b border-ink/20 pb-6">
              <div>
                <p className="font-serif text-3xl font-medium">{business.name}</p>
                <p className="mt-1 text-sm text-muted">Flooring sales &amp; installation · {business.area}</p>
                <p className="text-sm text-muted">
                  {business.phone} · {business.email}
                </p>
              </div>
              <div className="text-right">
                <p className="font-serif text-2xl font-medium">{title}</p>
                <p className="mt-1 text-sm">{number}</p>
                {date && <p className="text-sm text-muted">{date}</p>}
              </div>
            </header>
            {recipient && (
              <section className="mt-6 text-sm">
                <p className="text-xs tracking-wide text-muted uppercase">Prepared for</p>
                <p className="mt-1 font-medium">{recipient.name}</p>
                {recipient.lines.filter(Boolean).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </section>
            )}
            <div className="mt-6">{children}</div>
            <footer className="mt-10 border-t border-ink/20 pt-4 text-center text-xs text-muted">
              Thank you for choosing {business.name}. Questions? Call {business.phone}.
            </footer>
          </div>,
          document.body,
        )}
    </>
  )
}

export default PrintButton
