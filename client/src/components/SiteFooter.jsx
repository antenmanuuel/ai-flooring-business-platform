import { Link } from 'react-router'
import { business } from '../business'

function SiteFooter() {
  return (
    <footer className="bg-espresso text-white">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="font-serif text-lg font-semibold">{business.name}</p>
        <p className="text-sm text-white/85">
          <a href={business.phoneHref} className="hover:text-white">
            {business.phone}
          </a>
          <span aria-hidden="true"> · </span>
          <a href={`mailto:${business.email}`} className="hover:text-white">
            {business.email}
          </a>
          <span aria-hidden="true"> · </span>
          Serving {business.area}
          <span aria-hidden="true"> · </span>
          <Link to="/contact" className="underline-offset-2 hover:text-white hover:underline">
            Contact us
          </Link>
        </p>
      </div>
    </footer>
  )
}

export default SiteFooter
