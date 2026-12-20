// The switch on /admin/subscribers saves as it's changed, with Datastar, and the navigation bar's
// Subscribe button follows it. Email goes to the site's fake of SES, and Turnstile's keys are
// saved without the browser loading its widget (the fixture allows no request elsewhere).
import { test, expect } from '../../../../browser/fixtures.ts'

// AWS's example access key, which the fake of SES takes (see ../../dev/emails/handler.tsx, which
// Playwright can't import).
const EXAMPLE_AWS_KEY = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
}

test('switching subscriptions on and off saves it, once email and Turnstile are set up', async ({
  page,
  app,
}) => {
  await page.goto('/admin/subscribers')
  let toggle = page.getByRole('switch', { name: 'Enable subscriptions' })
  await expect(toggle).toBeDisabled()
  await expect(page.getByText('Email isn’t set up.')).toBeVisible()

  let form = (fields: Record<string, string>) => ({ form: fields })
  await page.request.post(
    '/admin/integrations/email',
    form({
      provider: 'ses',
      from: 'news@example.com',
      hourlyLimit: '1000',
      sesRegion: 'us-east-1',
      sesEndpoint: `${app.origin}/dev/ses`,
      sesAccessKeyId: EXAMPLE_AWS_KEY.accessKeyId,
      sesSecretAccessKey: EXAMPLE_AWS_KEY.secretAccessKey,
    }),
  )
  await page.request.post(
    '/admin/integrations/turnstile',
    form({
      siteKey: '1x00000000000000000000AA',
      secretKey: '1x0000000000000000000000000000000AA',
      enabled: 'on',
    }),
  )

  await page.goto('/admin/subscribers')
  await expect(page.locator('html')).not.toHaveAttribute('data-nonce')
  await expect(toggle).toBeEnabled()
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Subscribe' })).toBeVisible()
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/admin/subscribers')
  await expect(toggle).toBeChecked()
  let navbar = page.getByRole('banner')
  let subscribe = navbar.getByRole('link', { name: 'Subscribe' })
  await expect(subscribe).toBeInViewport({ ratio: 1 })
  await expect(navbar.getByRole('button', { name: 'Log out' })).toHaveCount(0)
  await page.goto('/')
  await expect(page.locator('.intro a')).toHaveCount(0)
  await expect(navbar.getByRole('link', { name: 'New Post' })).toBeInViewport({ ratio: 1 })
  await expect(navbar.getByRole('link', { name: 'RSS feed' })).toHaveAttribute('href', '/rss.xml')
  await expect(subscribe).toHaveAttribute('href', '/subscribe')
  await expect(subscribe).toBeInViewport({ ratio: 1 })

  // Double the root font size without measuring the buttons mid-transition.
  await page.addStyleTag({ content: 'html { font-size: 32px } header * { transition: none }' })
  await expect(navbar.getByRole('link', { name: 'Browser Test' })).toBeVisible()
  await expect(navbar.getByRole('link', { name: 'New Post' })).toBeInViewport({ ratio: 1 })
  let theme = navbar.getByRole('button', { name: 'Toggle dark mode' })
  await expect(theme).toBeInViewport({ ratio: 1 })
  await expect(navbar.getByRole('link', { name: 'RSS feed' })).toBeInViewport({ ratio: 1 })
  await expect(subscribe).toBeInViewport({ ratio: 1 })
  await theme.focus()
  await expect(navbar.getByText('Switch to dark theme')).toBeInViewport({ ratio: 1 })

  await page.goto('/admin/subscribers')
  await expect(page.locator('html')).not.toHaveAttribute('data-nonce')
  await toggle.click()
  await expect(subscribe).toHaveCount(0)
  await page.reload()
  await expect(toggle).not.toBeChecked()
  await expect(subscribe).toHaveCount(0)
  await page.goto('/')
  await expect(subscribe).toHaveCount(0)
})
