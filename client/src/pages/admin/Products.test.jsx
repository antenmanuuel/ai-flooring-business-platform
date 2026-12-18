import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../../api/client'
import { renderPage, testAdmin } from '../../test/renderPage'
import Products from './Products'

vi.mock('../../api/client', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }))

const oak = {
  productId: 2,
  name: 'Natural White Oak',
  category: 'Hardwood',
  manufacturer: 'Bruce',
  style: 'Solid plank',
  color: 'Natural',
  unitPrice: 7.5,
  pricingUnit: 'sq ft',
  dimensions: '3¼" planks',
  coveragePerBox: 22,
  description: 'Classic solid oak.',
  imageUrl: null,
}

const renderProducts = () => renderPage(<Products />, { path: '/admin/products', client: testAdmin })

// The value sent for one field of the multipart form.
const sent = (formData, key) => formData.get(key)

describe('Products', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: [oak] })
  })

  it('lists the catalog', async () => {
    renderProducts()
    const row = (await screen.findByText('Natural White Oak')).closest('tr')
    expect(within(row).getByText('$7.50/sq ft')).toBeInTheDocument()
    expect(within(row).getByText('Bruce · Solid plank')).toBeInTheDocument()
    expect(within(row).getByText('3¼" planks · 22 sq ft/box')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/admin/products')
  })

  it('shows when the catalog is empty or fails to load', async () => {
    api.get.mockResolvedValueOnce({ data: [] })
    const { unmount } = renderProducts()
    expect(await screen.findByText(/No products found/)).toBeInTheDocument()
    unmount()

    api.get.mockRejectedValueOnce({ response: { data: { error: 'Admins only.' } } })
    renderProducts()
    expect(await screen.findByText('Admins only.')).toBeInTheDocument()
  })

  it('adds a product and shows it in the table', async () => {
    api.post.mockResolvedValue({ data: { ...oak, productId: 9, name: 'Gray Tile', category: 'Porcelain tile' } })
    renderProducts()
    await screen.findByText('Natural White Oak')

    await userEvent.click(screen.getByRole('button', { name: 'Add product' }))
    await userEvent.type(screen.getByLabelText('Product Name *'), 'Gray Tile')
    await userEvent.selectOptions(screen.getByLabelText('Category / Type *'), 'Porcelain tile')
    await userEvent.type(screen.getByLabelText('Color *'), 'Gray')
    await userEvent.type(screen.getByLabelText('Manufacturer / Brand *'), 'Daltile')
    await userEvent.type(screen.getByLabelText('Material / Style *'), '12x24')
    await userEvent.type(screen.getByLabelText('Unit Price ($) *'), '4.25')
    await userEvent.click(screen.getByRole('button', { name: 'Save product' }))

    expect(await screen.findByText('Gray Tile')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Add product' })).not.toBeInTheDocument()
    const [url, formData] = api.post.mock.calls[0]
    expect(url).toBe('/admin/products')
    expect(sent(formData, 'name')).toBe('Gray Tile')
    expect(sent(formData, 'category')).toBe('Porcelain tile')
    expect(sent(formData, 'unitPrice')).toBe('4.25')
    expect(sent(formData, 'removeImage')).toBe('true')
    expect(formData.has('dimensions')).toBe(false) // optional and empty
  })

  it('checks the fields before sending', async () => {
    renderProducts()
    await screen.findByText('Natural White Oak')
    await userEvent.click(screen.getByRole('button', { name: 'Add product' }))
    await userEvent.type(screen.getByLabelText('Unit Price ($) *'), '7.555')
    await userEvent.click(screen.getByRole('button', { name: 'Save product' }))

    expect(screen.getByText('Name is required.')).toBeInTheDocument()
    expect(screen.getByText('Enter a price like 7.50 (up to 2 decimal places).')).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()
  })

  it("edits a product with its current values filled in, and shows the server's field errors", async () => {
    api.put
      .mockRejectedValueOnce({ response: { data: { error: 'Please fix the highlighted fields.', fields: { name: 'Name is taken.' } } } })
      .mockResolvedValueOnce({ data: { ...oak, unitPrice: 8.25 } })
    renderProducts()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))

    expect(screen.getByLabelText('Product Name *')).toHaveValue('Natural White Oak')
    const price = screen.getByLabelText('Unit Price ($) *')
    await userEvent.clear(price)
    await userEvent.type(price, '8.25')
    await userEvent.click(screen.getByRole('button', { name: 'Update product' }))
    expect(await screen.findByText('Name is taken.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Please fix the highlighted fields.')

    await userEvent.click(screen.getByRole('button', { name: 'Update product' }))
    expect(await screen.findByText('$8.25/sq ft')).toBeInTheDocument()
    expect(api.put).toHaveBeenLastCalledWith('/admin/products/2', expect.any(FormData), expect.anything())
  })

  it('rejects a photo of the wrong type', async () => {
    renderProducts()
    await screen.findByText('Natural White Oak')
    await userEvent.click(screen.getByRole('button', { name: 'Add product' }))
    const gif = new File(['GIF89a'], 'floor.gif', { type: 'image/gif' })
    await userEvent.upload(screen.getByLabelText('Choose photo'), gif, { applyAccept: false })
    expect(screen.getByText('Image must be a JPG, PNG or WebP file.')).toBeInTheDocument()
  })

  it('removes a product after confirming', async () => {
    api.delete.mockResolvedValue({})
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    renderProducts()
    const remove = await screen.findByRole('button', { name: 'Remove' })

    await userEvent.click(remove)
    expect(api.delete).not.toHaveBeenCalled()
    await userEvent.click(remove)
    expect(api.delete).toHaveBeenCalledWith('/admin/products/2')
    expect(screen.queryByText('Natural White Oak')).not.toBeInTheDocument()
  })
})
