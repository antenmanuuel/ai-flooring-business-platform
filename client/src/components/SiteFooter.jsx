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
        </p>
      </div>
    </footer>
  )
}

export default SiteFooter
