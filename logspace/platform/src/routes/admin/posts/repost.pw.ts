import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { expect, test } from '../../../../browser/fixtures.ts'

test('an admin can cross-post an older photo again and see its link without reloading', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.getByLabel('Site URL', { exact: true }).fill('https://example.com')
  await page.getByRole('form', { name: 'Site' }).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('status')).toContainText('Saved')
  let photo = fileURLToPath(
    new URL('../../../../test/content/posts/drdp3ei6fd/hike-1.jpg', import.meta.url),
  )
  let response = await page.request.post('/admin/posts', {
    multipart: {
      post_id: 'oldphoto01',
      caption: 'Caught the last light on the ridge trail this evening. Worth every switchback.',
      image_uploads: { name: 'trail.jpg', mimeType: 'image/jpeg', buffer: await readFile(photo) },
    },
  })
  expect(response.ok()).toBe(true)
  await page.goto('/posts/oldphoto01')
  let actions = page.getByRole('button', { name: 'Post actions' })
  let instagram = page.getByRole('menuitem', { name: /Post to Instagram/ })
  let dialog = page.getByRole('dialog')
  await actions.click()
  await expect(instagram).toContainText('Not connected')
  await expect(instagram).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.request.post('/admin/integrations/buffer', { form: { apiKey: 'fixture-key' } })
  await actions.click()
  await expect(instagram).toBeEnabled()
  await expect(page.getByRole('menuitem')).toHaveText([
    'Share',
    'Post to Instagram',
    'Post to Twitter',
    'Post to Substack',
  ])
  await instagram.click()
  await expect(dialog).toContainText('@mira')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await actions.click()
  await instagram.click()
  await dialog.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(dialog.getByRole('status')).toHaveText('Posting…')
  app.release('/publish')
  let link = 'https://www.instagram.com/p/example/'
  await expect(dialog.getByRole('status')).toContainText('Posted to Instagram.')
  await expect(dialog.getByRole('link', { name: link })).toHaveAttribute('href', link)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('link', { name: 'View on Instagram' })).toHaveAttribute('href', link)
  await actions.click()
  await expect(instagram).toHaveText('Post to Instagram')
  await instagram.click()
  await expect(dialog).toContainText('already posted to Instagram')
  await expect(dialog.getByRole('link', { name: link })).toHaveAttribute('href', link)
  await dialog.getByRole('button', { name: 'Post again' }).click()
  await expect(dialog.getByRole('status')).toContainText('Posted to Instagram.')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await actions.click()
  await page.getByRole('menuitem', { name: 'Post to Substack' }).click()
  await expect(dialog).toContainText('Post a Substack Note as @mira?')
  await dialog.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText('rate limit')
  await page.context().clearCookies()
  await page.reload()
  await expect(actions).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View on Instagram' })).toHaveAttribute('href', link)
})

test('an older Markdown post goes to the confirmed Substack publication', async ({ page }) => {
  await page.request.post('/admin/posts', {
    form: { post_id: 'oldstory01', markdown: 'A quiet morning\n\nI took the long way home today.' },
  })
  await page.request.post('/admin/integrations/substack', { form: { cookie: 'fixture-session' } })
  await page.goto('/posts/oldstory01')
  let actions = page.getByRole('button', { name: 'Post actions' })
  let substack = page.getByRole('menuitem', { name: /Post to Substack/ })
  let dialog = page.getByRole('dialog')
  await actions.click()
  await substack.click()
  await expect(dialog).toContainText('fieldletters.substack.com')
  await expect(dialog).toContainText('email all Substack subscribers')
  await dialog.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(dialog.getByRole('link')).toHaveAttribute(
    'href',
    'https://fieldletters.substack.com/p/a-quiet-morning',
  )
  await page.reload()
  await actions.click()
  await substack.click()
  await expect(dialog).toContainText('already posted to Substack')
  await expect(dialog).toContainText('email all Substack subscribers')
  await expect(dialog.getByRole('link')).toHaveAttribute(
    'href',
    'https://fieldletters.substack.com/p/a-quiet-morning',
  )
  await dialog.getByRole('button', { name: 'Post again' }).click()
  await expect(dialog.getByRole('status')).toContainText('Posted to Substack.')
})
