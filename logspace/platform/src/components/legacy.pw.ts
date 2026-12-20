import { expect, test } from '../../browser/fixtures.ts'

// Exercise both fallbacks in the regular Chromium and WebKit runs. Make @layer an unknown rule for
// pre-layer engines, but keep them in the other case to catch cascade regressions.
for (let layers of [true, false]) {
  test(`reading without light-dark(), ${layers ? 'with' : 'without'} layers`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.route('/', async (route) => {
      let response = await route.fetch()
      let body = (await response.text()).replace(/<style>(.*?)<\/style>/s, (_, css: string) => {
        css = css
          .replaceAll('light-dark(', 'unsupported(')
          .replace('selector(&)', 'selector(:unsupported)')
        if (!layers)
          css = css.replaceAll('@layer', '@unknown').replaceAll('revert-layer', 'unsupported')
        return `<style>${css}</style>`
      })
      await route.fulfill({ response, body })
    })
    await page.goto('/')
    let root = page.locator('html')
    await expect(root).toHaveCSS('background-color', 'rgb(22, 22, 22)')
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(222, 222, 222)')
    await expect(page.getByRole('button', { name: 'Toggle dark mode' })).toBeInViewport()
    expect(await root.evaluate((el) => el.scrollWidth <= innerWidth)).toBe(true)
    await expect(root).not.toHaveAttribute('data-nonce')
    await page.getByRole('button', { name: 'Toggle dark mode' }).click()
    await page.reload()
    await expect(root).toHaveClass('light')
    await expect(root).toHaveCSS('background-color', 'rgb(250, 250, 250)')
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(34, 34, 34)')
    await page.emulateMedia({ colorScheme: 'light' })
    await expect(root).not.toHaveAttribute('data-nonce')
    await page.getByRole('button', { name: 'Toggle dark mode' }).click()
    await expect(root).toHaveClass('dark')
    await expect(root).toHaveCSS('background-color', 'rgb(22, 22, 22)')
  })
}
