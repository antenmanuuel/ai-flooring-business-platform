import { useEffect, useState } from 'react'
import api from '../../api/client'
import ProductFormModal from '../../components/admin/ProductFormModal'
import ProductsTable from '../../components/admin/ProductsTable'
import { errorMessage } from '../../components/admin/productForm'

// Anna's catalog: list, add, edit and remove products (the form is ProductFormModal).
export default function Products() {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // The product being edited, null while adding one, or undefined when the form is closed.
  const [editing, setEditing] = useState(undefined)

  useEffect(() => {
    api
      .get('/admin/products')
      .then(({ data }) => setProducts(data))
      .catch((err) => setError(errorMessage(err, 'Failed to load products')))
      .finally(() => setLoading(false))
  }, [])

  function handleSaved(saved) {
    setProducts((prev) =>
      prev.some((p) => p.productId === saved.productId)
        ? prev.map((p) => (p.productId === saved.productId ? saved : p))
        : [...prev, saved],
    )
    setEditing(undefined)
  }

  async function handleRemove(product) {
    if (!window.confirm(`Remove "${product.name}" from the catalog?`)) return
    try {
      await api.delete(`/admin/products/${product.productId}`)
      setProducts((prev) => prev.filter((p) => p.productId !== product.productId))
    } catch (err) {
      setError(errorMessage(err, 'Failed to delete product'))
    }
  }

  return (
    <div>
      <div className="mb-7 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium text-ink">Flooring catalog</h1>
          <p className="mt-1 text-sm text-muted">Products and prices clients can choose from.</p>
        </div>
        <button
          onClick={() => setEditing(null)}
          className="cursor-pointer rounded-md bg-espresso px-4 py-2.5 text-sm font-medium text-cream transition hover:bg-espresso-dark"
        >
          Add product
        </button>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <ProductsTable products={products} loading={loading} onEdit={setEditing} onRemove={handleRemove} />

      {editing !== undefined && (
        <ProductFormModal
          key={editing?.productId ?? 'new'}
          product={editing}
          onSaved={handleSaved}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  )
}
