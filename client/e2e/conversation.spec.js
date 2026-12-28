import { expect, test } from '@playwright/test'
import { E2E_ADMIN, createApprovedClient, createProduct, createRequest, logInAs, logOut, uniqueEmail } from './helpers.js'

// The client changes a request before it's quoted and writes to Anna about it; Anna sees the message on her
// overview and replies. A visitor's contact form message lands in Anna's inbox.
test('change a request, message Anna, and the contact form inbox', async ({ page, baseURL }) => {
  test.setTimeout(120_000)
  const productName = await createProduct(baseURL)
  const client = await createApprovedClient(baseURL, 'Omar')
  const requestId = await createRequest(baseURL, client, productName, 'Den')

  // The client renames the room and writes to Anna.
  await logInAs(page, client.email, client.password)
  await page.goto(`/client/requests/${requestId}`)
  await page.getByRole('link', { name: 'Change request' }).click()
  await page.getByLabel('Room name').fill('Family room')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status')).toHaveText('Your changes are saved.')
  await expect(page.getByRole('heading', { name: 'Family room' })).toBeVisible()
  await page.getByLabel('New message').fill('Is next Friday OK to measure?')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByText('Is next Friday OK to measure?')).toBeVisible()
  await logOut(page)

  // A visitor uses the contact form.
  const visitor = uniqueEmail('visitor')
  await page.goto('/contact')
  await page.getByLabel('Name').fill('Pat Visitor')
  await page.getByLabel('Email').fill(visitor)
  await page.getByLabel('Message').fill('Do you install in Toledo?')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByRole('status')).toContainText('Message sent')

  // Anna sees both on her overview, replies to the client and handles the contact message.
  await logInAs(page, E2E_ADMIN.email, E2E_ADMIN.password)
  await page.getByRole('link', { name: `Omar Tester sent a message about R-${requestId}` }).click()
  await expect(page.getByText('Is next Friday OK to measure?')).toBeVisible()
  await page.getByLabel('New message').fill('Friday works, see you at 10 AM.')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByText('Friday works, see you at 10 AM.')).toBeVisible()

  await page.getByRole('link', { name: 'Inbox' }).click()
  const message = page.getByRole('listitem').filter({ hasText: visitor })
  await expect(message).toContainText('Do you install in Toledo?')
  await message.getByRole('button', { name: 'Mark handled' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: visitor })).toHaveCount(0)
  await logOut(page)

  // The client sees Anna's reply waiting on their dashboard.
  await logInAs(page, client.email, client.password)
  await expect(page.getByText('Anna sent a message about your Family room')).toBeVisible()
})
