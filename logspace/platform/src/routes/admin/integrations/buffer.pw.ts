import { fileURLToPath } from 'node:url'
import { caption, expect, openComposer, test } from '../../../../browser/fixtures.ts'

test('Buffer choices survive errors and media changes, then public links fit beside the timestamp', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin/branding')
  await page.getByLabel('Site URL', { exact: true }).fill('https://example.com')
  await page.getByRole('form', { name: 'Site' }).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('status')).toContainText('Saved')
  await page.goto('/admin/integrations')
  await page.getByText('Buffer', { exact: true }).click()
  await page.getByLabel('Buffer API key').fill('fixture-key')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByLabel('Buffer API key')).toHaveValue('')
  await expect(page.locator('.buffer-row')).toHaveCount(3)
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Channels refreshed')
  await openComposer(page)
  let twitter = page.getByRole('checkbox', { name: /Twitter/ })
  let instagram = page.getByRole('checkbox', { name: /Instagram/ })
  let substack = page.getByRole('checkbox', { name: /Substack/ })
  let post = page.getByRole('button', { name: 'Post', exact: true })
  await expect(twitter).toBeChecked()
  await expect(substack).toBeChecked()
  await expect(instagram).toBeDisabled()
  await expect(page.getByText('Cross-post with Buffer')).toHaveCount(0)
  let hint = page.locator('.buffer-list [data-tooltip]')
  await expect(hint).toHaveCSS('opacity', '0')
  await page.locator('label.buffer-row:has(:disabled)').focus()
  await expect(hint).toHaveText('Add a photo or video')
  await expect(hint).toHaveCSS('opacity', '1')
  await twitter.uncheck()
  await post.click()
  await expect(page.getByRole('alert')).toContainText('Write something')
  await expect(twitter).not.toBeChecked()
  await caption(page, 'Taking the long way home.')
  let photo = fileURLToPath(
    new URL('../../../../test/content/posts/drdp3ei6fd/hike-1.jpg', import.meta.url),
  )
  let add = () => page.getByLabel('Add photos').setInputFiles(photo)
  await add()
  await expect(instagram).toBeChecked()
  await expect(twitter).not.toBeChecked()
  await instagram.uncheck()
  await page.getByRole('button', { name: 'Remove hike-1.jpg' }).click()
  await expect(instagram).toBeDisabled()
  await add()
  await expect(instagram).toBeEnabled()
  await expect(instagram).not.toBeChecked()
  await instagram.check()
  await twitter.check()
  await post.click()
  await expect(page.locator('.post-page')).toBeVisible()
  await expect(page.locator('#share-results')).toHaveCount(0)
  await expect(page.locator('#social-links a')).toHaveCount(0)
  let layout = async (width: number) => {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', width)
    return page
      .locator('.post-meta, .post-meta time, .share-button, .caption, .back-home')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
  }
  let measurements = new Map<number, Awaited<ReturnType<typeof layout>>>()
  for (let width of [320, 390, 1100]) measurements.set(width, await layout(width))
  app.release('/publish')
  await expect(page.getByRole('link', { name: 'View on Instagram' })).toHaveAttribute(
    'href',
    'https://www.instagram.com/p/example/',
  )
  await expect(page.getByRole('link', { name: 'View on X' })).toHaveAttribute(
    'href',
    'https://x.com/mira/status/123',
  )
  await expect(page.locator('#social-links a')).toHaveCount(2)
  for (let [width, before] of measurements) expect(await layout(width)).toEqual(before)
  await expect(page.locator('body')).not.toContainText('rate limit')
  let id = new URL(page.url()).pathname.split('/').at(-1)
  await page.goto(`/admin/posts/${id}/edit`)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  let results = page.locator('#share-results')
  await expect(results).toContainText('Published')
  await expect(results).toContainText('rate limit')
  await page.goto('/admin/integrations')
  await page.getByText('Buffer', { exact: true }).click()
  await page
    .locator('details:has(#buffer-heading)')
    .getByRole('button', { name: 'Disconnect' })
    .click()
  await openComposer(page)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
})
