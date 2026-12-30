import { expect, openComposer, test } from '../../../../browser/fixtures.ts'

test('Markdown switches Notes to an article and checks both connections before posting', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByLabel('Site URL', { exact: true }).fill('https://example.com')
  await page.getByRole('form', { name: 'Site' }).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('status')).toContainText('Saved')
  await page.goto('/admin/integrations')
  await page.getByText('Buffer', { exact: true }).click()
  await page.getByLabel('Buffer API key').fill('fixture-key')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByLabel('Buffer API key')).toHaveValue('')
  await page.getByText('Substack', { exact: true }).click()
  await page.getByLabel('Substack session cookie').fill('fixture-session')
  await page
    .locator('details:has(#substack-heading)')
    .getByRole('button', { name: 'Connect' })
    .click()
  await expect(page.getByLabel('Substack session cookie')).toHaveValue('')
  const section = page.locator('details:has(#substack-heading)')
  const publication = section.getByRole('combobox', { name: 'Publication' })
  await expect(publication).toHaveValue('21')
  await expect(publication.locator('option')).toHaveText(['trailnotes', 'fieldletters'])
  await publication.selectOption('14')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(section.getByRole('status')).toHaveText('Publication saved.')
  await expect(section.locator('summary')).toContainText('trailnotes')
  await expect(publication).toHaveValue('14')
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 390)
  await openComposer(page)
  let notes = page.getByRole('checkbox', { name: /Substack Notes/ })
  let article = page.getByRole('checkbox', { name: /Substack trailnotes/ })
  let toggle = page.getByRole('button', { name: 'Markdown' })
  await expect(notes).toBeChecked()
  await expect(article).toHaveCount(0)
  await toggle.click()
  await expect(article).toBeChecked()
  await expect(notes).toHaveCount(0)
  await expect(page.locator('#composer')).not.toContainText('fieldletters')
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('checkbox')).toHaveCount(3)
  await expect(page.locator('#composer')).not.toContainText('.substack.com')
  await expect(page.locator('#composer')).not.toContainText('All subscribers')
  await article.uncheck()
  await toggle.click()
  await expect(notes).toBeChecked()
  await toggle.click()
  await expect(article).not.toBeChecked()
  await article.check()
  await page
    .getByRole('textbox', { name: 'Markdown' })
    .fill('A quiet morning\n\nI took the long way home today.')
  await expect(page.locator('#composer-preview')).toContainText('A quiet morning')
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 390)
  app.release('/publish')
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(page.getByRole('link', { name: 'View on Substack' })).toHaveAttribute(
    'href',
    'https://trailnotes.substack.com/p/a-quiet-morning',
  )
  await expect(page.getByRole('link', { name: 'View on X' })).toBeVisible()
  app.release('/expired')
  app.release('/revoked')
  await openComposer(page)
  await expect(page.getByRole('alert')).toHaveText([
    'Check Buffer API key & permissions Manage',
    'Substack session invalid or expired Manage',
  ])
  await toggle.click()
  await expect(article).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: /Twitter/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeEnabled()
  const lastRow = page.locator('label.buffer-row').last()
  const warning = page.getByRole('alert').first()
  expect(await lastRow.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
    await warning.evaluate((el) => el.getBoundingClientRect().top),
  )
  let popup = page.waitForEvent('popup')
  await page.locator('a[href*="manage=substack"]').click()
  let manage = await popup
  await expect(manage.getByLabel('Substack session cookie')).toBeVisible()
  await manage.close()
})
