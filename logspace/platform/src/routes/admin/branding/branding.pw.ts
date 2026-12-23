import { fileURLToPath } from 'node:url'
import { expect, test } from '../../../../browser/fixtures.ts'

test('branding sections save independently and keep drafts and validation feedback', async ({
  page,
}) => {
  let site = page.getByRole('form', { name: 'Site' })
  let home = page.getByRole('form', { name: 'Home Page' })
  let about = page.getByRole('form', { name: 'About Page' })
  await expect(page.locator('html')).not.toHaveAttribute('data-nonce')
  for (let form of [site, home, about]) {
    await expect(form.locator('button')).toHaveText('Save')
    await expect(form.getByRole('heading').locator('a')).toHaveCount(0)
  }
  await expect(site.getByRole('heading')).toHaveId('site')
  await expect(home.getByRole('heading')).toHaveId('home-page')
  await expect(about.getByRole('heading')).toHaveId('about-page')
  await page.getByLabel('Site title', { exact: true }).fill('')
  await expect(site.getByRole('status')).toHaveCount(0)
  await site.locator('button').click()
  await expect(site.getByRole('alert')).toContainText('The site needs a title')
  let banner = home.getByLabel('Banner image', { exact: true })
  await banner.setInputFiles(
    fileURLToPath(new URL('../../../../test/content/posts/drdp3ei6fd/hike-1.jpg', import.meta.url)),
  )
  await home.locator('button').click()
  await expect(home.getByRole('alert')).toContainText('Describe the banner image')
  await about.getByRole('checkbox').check()
  await about.locator('button').click()
  await expect(about.getByRole('alert')).toContainText('Add text')
  await about.getByRole('textbox').fill('A bit about me')
  await about.locator('button').click()
  await expect(about.getByRole('status')).toHaveText('Saved.')
  await expect(page.locator('header').getByRole('link', { name: 'About' })).toHaveCount(0)
  await expect(site.getByRole('alert')).toBeVisible()
  await expect(home.getByRole('alert')).toBeVisible()
  await expect(banner).toHaveValue(/hike-1.jpg$/)
  await home.getByLabel('Banner image alt text').fill('A hike')
  await home.locator('button').click()
  await expect(home.getByRole('status')).toHaveText('Saved.')
  await expect(home.getByRole('alert')).toHaveCount(0)
  await expect(page.getByLabel('Site title', { exact: true })).toHaveValue('')
  await page.reload()
  await expect(page.getByLabel('Site title', { exact: true })).toHaveValue('Browser Test')
  await expect(home.locator('.banner-preview')).toBeVisible()
  await expect(about.getByRole('textbox')).toHaveValue('A bit about me')

  await page.goto('/')
  let sections = page.getByRole('navigation', { name: 'Site sections' })
  await expect(sections.getByRole('link')).toHaveText(['All posts', 'Articles', 'Media', 'About'])
  await sections.getByRole('link', { name: 'About' }).click()
  await expect(page).toHaveURL(/\/about$/)
  await expect(sections.locator('[aria-current="page"]')).toHaveText('About')
  await expect(page.getByText('A bit about me')).toBeVisible()
})

test('Log out stays visible and works after saving a long site title on mobile', async ({
  page,
}) => {
  let site = page.getByRole('form', { name: 'Site' })
  await page.setViewportSize({ width: 320, height: 640 })
  let title = 'A much longer title than will fit on a phone'
  await site.getByLabel('Site title', { exact: true }).fill(title)
  await site.getByRole('button', { name: 'Save' }).click()
  let navbar = page.getByRole('banner')
  await expect(navbar.getByRole('link', { name: title })).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  let theme = navbar.getByRole('button', { name: 'Toggle dark mode' })
  await expect(theme).toBeInViewport({ ratio: 1 })
  let logout = navbar.getByRole('button', { name: 'Log out' })
  await expect(logout).toBeInViewport({ ratio: 1 })
  await theme.focus()
  await page.keyboard.press('Tab')
  await expect(logout).toBeFocused()
  await expect(navbar.getByText('Log out')).toHaveCSS('opacity', '1')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/admin\/login$/)
})
