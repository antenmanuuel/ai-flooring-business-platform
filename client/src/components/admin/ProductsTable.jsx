import { sizeAndCoverage } from './productForm'

const COLUMNS = ['Product', 'Category', 'Brand / Style', 'Color', 'Price', 'Size / Coverage']

function Message({ children }) {
  return (
    <tr>
      <td colSpan={COLUMNS.length + 1} className="px-5 py-8 text-center text-muted">
        {children}
      </td>
    </tr>
  )
}

function ProductRow({ product: p, onEdit, onRemove }) {
  return (
    <tr className="align-top transition hover:bg-sand/25">
      <td className="px-5 py-4">
        <div className="flex gap-3">
          {p.imageUrl ? (
            <img src={p.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-md border border-line object-cover" />
          ) : (
            <div className="h-12 w-12 shrink-0 rounded-md border border-dashed border-line bg-sand/40" />
          )}
          <div>
            <div className="font-medium text-ink">{p.name}</div>
            {p.description && <div className="mt-1 max-w-[200px] text-xs leading-relaxed text-muted">{p.description}</div>}
          </div>
        </div>
      </td>
      <td className="px-5 py-4 text-ink">{p.category}</td>
      <td className="px-5 py-4 text-ink">
        {p.manufacturer} · {p.style}
      </td>
      <td className="px-5 py-4 text-ink">{p.color}</td>
      <td className="px-5 py-4 whitespace-nowrap text-ink">
        ${Number(p.unitPrice).toFixed(2)}/{p.pricingUnit}
      </td>
      <td className="px-5 py-4 text-ink">{sizeAndCoverage(p)}</td>
      <td className="px-5 py-4">
        <div className="flex justify-end gap-2">
          <button
            onClick={() => onEdit(p)}
            className="cursor-pointer rounded-md border border-line bg-cream px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-sand"
          >
            Edit
          </button>
          <button
            onClick={() => onRemove(p)}
            className="cursor-pointer rounded-md border border-red-200 bg-cream px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50"
          >
            Remove
          </button>
        </div>
      </td>
    </tr>
  )
}

// The catalog table on Anna's Products page.
function ProductsTable({ products, loading, onEdit, onRemove }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white/75">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-line bg-sand/60 text-[11px] font-semibold tracking-wider text-muted uppercase">
            {COLUMNS.map((column) => (
              <th key={column} className="px-5 py-3.5">
                {column}
              </th>
            ))}
            <th className="px-5 py-3.5 text-right"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line text-sm">
          {loading ? (
            <Message>Loading products...</Message>
          ) : products.length === 0 ? (
            <Message>No products found. Click &quot;Add product&quot; to create one.</Message>
          ) : (
            products.map((p) => <ProductRow key={p.productId} product={p} onEdit={onEdit} onRemove={onRemove} />)
          )}
        </tbody>
      </table>
    </div>
  )
}

export default ProductsTable
