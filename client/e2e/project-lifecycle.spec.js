import { expect, test } from '@playwright/test'
import { E2E_ADMIN, createApprovedClient, createProduct, createRequest, logInAs, logOut } from './helpers.js'

// The whole life of a project after the request: Anna quotes it, the client accepts, Anna schedules the
// installation, bills it and records the payments, and the client sees each step.
test('quote, accept, schedule, invoice and pay', async ({ page, baseURL }) => {
  test.setTimeout(120_000) // four logins and every step of a project
  const productName = await createProduct(baseURL)
  const client = await createApprovedClient(baseURL, 'Lena')
  const requestId = await createRequest(baseURL, client, productName)
  page.on('dialog', (dialog) => dialog.accept())

  // Anna writes the quote: 110 sq ft of oak (100 + 10% waste) x $7.50 = $825, installation 100 x $3 = $300,
  // removal 100 x $1 = $100; $1,225 + 6% tax = $1,298.50.
  await logInAs(page, E2E_ADMIN.email, E2E_ADMIN.password)
  await page.goto(`/admin/requests/${requestId}`)
  await page.getByRole('button', { name: 'Write quote' }).click()
  await page.getByLabel('Line 2 unit price').fill('3')
  await page.getByLabel('Line 3 unit price').fill('1')
  await expect(page.getByTestId('quote-total')).toHaveText('$1,298.50')
  await page.getByRole('button', { name: 'Send quote' }).click()
  await expect(page.getByRole('status')).toContainText('Quote sent')
  await logOut(page)

  // The client accepts it.
  await logInAs(page, client.email, client.password)
  await page.goto(`/client/requests/${requestId}`)
  await expect(page.getByText('Your quote is ready.')).toBeVisible()
  await page.getByRole('button', { name: 'Accept quote' }).click()
  await expect(page.getByRole('status')).toContainText('Thank you!')
  await logOut(page)

  // Anna schedules it, bills it, and records the payment in full.
  await logInAs(page, E2E_ADMIN.email, E2E_ADMIN.password)
  await page.getByRole('link', { name: 'Orders' }).click()
  const order = page.getByRole('article').filter({ hasText: `R-${requestId}` })
  await order.getByRole('button', { name: 'Manage' }).click()
  await order.getByLabel('Installation date').fill('2030-06-15')
  await order.getByRole('button', { name: 'Save order' }).click()
  await expect(order.getByRole('status')).toContainText('emailed their installation date')
  await order.getByRole('button', { name: 'Create invoice for $1,298.50' }).click()
  await order.getByRole('link', { name: /^INV-/ }).click()
  await page.getByRole('button', { name: 'Record payment' }).click() // the amount starts at what's owed
  await expect(page.getByText('Paid', { exact: true })).toBeVisible()
  await logOut(page)

  // The client sees the date and the paid invoice.
  await logInAs(page, client.email, client.password)
  await page.goto(`/client/requests/${requestId}`)
  await expect(page.getByText('Your installation is scheduled for Jun 15, 2030.')).toBeVisible()
  await expect(page.getByText(/^Invoice INV-/)).toBeVisible()
  await expect(page.getByText('Left to pay')).toBeVisible()
  await expect(page.getByText('$0.00')).toBeVisible()
})
