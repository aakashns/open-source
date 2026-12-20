import { expect, test } from '../../browser/fixtures.ts'

test('the navbar hides on scroll down and returns on a small scroll up or keyboard focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 640 })
  await page.goto('/admin/branding')
  await expect(page.locator('html')).not.toHaveAttribute('data-nonce')
  let navbar = page.getByRole('banner')
  let bottom = () => navbar.evaluate((bar) => bar.getBoundingClientRect().bottom)
  await expect(navbar).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => window.scrollTo(0, 240))
  await expect.poll(bottom).toBeLessThanOrEqual(0)
  await page.evaluate(() => window.scrollBy(0, -4))
  await expect(navbar).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => window.scrollBy(0, 80))
  await expect.poll(bottom).toBeLessThanOrEqual(0)
  await page.keyboard.press('Tab')
  await expect(navbar.getByRole('link', { name: 'Browser Test' })).toBeFocused()
  await expect(navbar).toBeInViewport({ ratio: 1 })
})
