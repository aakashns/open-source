import { test, expect, openComposer, caption, composePath } from '../../../../browser/fixtures.ts'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'

const photo = fileURLToPath(
  new URL('../../../../test/content/posts/drdp3ei6fd/hike-1.jpg', import.meta.url),
)
const secondPhoto = fileURLToPath(
  new URL('../../../../test/content/posts/drdp3ei6fd/hike-2.jpg', import.meta.url),
)
const video = fileURLToPath(
  new URL('../../../../test/content/posts/steq6e0rsh/flower.mp4', import.meta.url),
)

async function upload(page: Page, label: string, files: string | string[]) {
  const response = page.waitForResponse((response) => response.url().endsWith('/media'))
  await page.getByLabel(label, { exact: true }).setInputFiles(files)
  expect((await response).status()).toBe(200)
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeEnabled()
}

async function publish(page: Page) {
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(page).toHaveURL(/\/posts\/[a-z0-9]{10}$/)
}

async function loadedImages(page: Page, selector: string, count: number) {
  await expect(page.locator(selector)).toHaveCount(count)
  await expect
    .poll(() =>
      page
        .locator(selector)
        .evaluateAll((images) =>
          images.every(
            (image) =>
              image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
          ),
        ),
    )
    .toBe(true)
}

test('a text post, previewed as it’s typed', async ({ page }) => {
  await openComposer(page)
  await expect(page.getByLabel('Caption', { exact: true })).toBeFocused()
  await caption(page, 'A text post from the browser')
  await publish(page)
  await expect(page.locator('main')).toContainText('A text post from the browser')
  await page.goto('/')
  await expect(page.locator('main')).toContainText('A text post from the browser')
})

// The fixture's fake sites hold a page under /held/ until it's released.
const LOADING = 'Loading link preview…'
const linkCard = (page: Page) => page.locator('#composer-preview .link-preview')
// One input event, like a paste. (Links show without their scheme, so caption() can't check.)
const paste = (page: Page, text: string) => page.getByLabel('Caption', { exact: true }).fill(text)

// Once a link's card is fetched and saved, any request still waiting for it has been answered.
async function cardSaved(page: Page, url: string) {
  let query = new URLSearchParams({ id: `link-card-${crypto.randomUUID()}`, url })
  let response = await page.request.get(`/admin/posts/link-card?${query}`)
  expect(await response.text()).toContain(`Page ${new URL(url).pathname}`)
}

test('a pasted link previews right away, then its card loads without typing again', async ({
  page,
  app,
}) => {
  await openComposer(page)
  await paste(page, 'Worth reading https://links.example/held/one')
  await expect(linkCard(page)).toContainText('links.example')
  await expect(linkCard(page)).toContainText(LOADING)
  await app.fetched('/held/one')
  app.release('/held/one')
  await expect(linkCard(page)).toContainText('Page /held/one')
  await expect(linkCard(page)).not.toContainText(LOADING)
  await expect(page.locator('#composer-preview')).toContainText('Worth reading')
})

test('a link’s late card doesn’t replace a newer link’s', async ({ page, app }) => {
  await openComposer(page)
  await paste(page, 'https://links.example/held/old')
  await expect(linkCard(page)).toContainText(LOADING)
  await app.fetched('/held/old')
  await paste(page, 'https://links.example/new')
  await expect(linkCard(page)).toContainText('Page /new')
  app.release('/held/old')
  await cardSaved(page, 'https://links.example/held/old')
  await expect(linkCard(page)).toHaveCount(1)
  await expect(linkCard(page)).toContainText('Page /new')
})

test('a link’s late card doesn’t replace photos added since', async ({ page, app }) => {
  await openComposer(page)
  await paste(page, 'https://links.example/held/photo')
  await expect(linkCard(page)).toContainText(LOADING)
  await app.fetched('/held/photo')
  await upload(page, 'Add photos', photo)
  await loadedImages(page, '#composer-preview .carousel-inline img', 1)
  await expect(linkCard(page)).toHaveCount(0)
  app.release('/held/photo')
  await cardSaved(page, 'https://links.example/held/photo')
  await expect(linkCard(page)).toHaveCount(0)
  await expect(page.locator('#composer-preview .carousel-inline img')).toHaveCount(1)
})

test('photos upload as they’re chosen, and one can be taken out', async ({ page }) => {
  await openComposer(page)
  await caption(page, 'Two photos, then one')
  await upload(page, 'Add photos', [photo, secondPhoto])
  const markdown = page.getByRole('button', { name: 'Markdown' })
  await expect(markdown).toBeVisible()
  await expect(markdown).toBeDisabled()
  await loadedImages(page, '#composer-media img', 2)
  await loadedImages(page, '#composer-preview .carousel-inline img', 2)
  await page.getByRole('button', { name: 'Remove hike-2.jpg', exact: true }).click()
  await loadedImages(page, '#composer-media img', 1)
  await publish(page)
  await loadedImages(page, 'main article .carousel-inline img', 1)
  await expect(page.locator('main')).toContainText('Two photos, then one')
  // Public media is served without the admin cookie.
  const image = await page.locator('main article .carousel-inline img').getAttribute('src')
  expect((await page.request.get(image ?? '')).status()).toBe(200)
})

// Pastes or drops `files` on the caption, as the browser would, and waits for their upload.
async function transfer(page: Page, event: 'paste' | 'drop', files: string[]) {
  const contents = files.map((file) => ({
    name: file.split('/').pop() ?? '',
    bytes: [...readFileSync(file)],
  }))
  const response = page.waitForResponse((response) => response.url().endsWith('/media'))
  await page.locator('#writing').evaluate(
    (element, { event, contents }) => {
      const data = new DataTransfer()
      for (const { name, bytes } of contents) {
        data.items.add(new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' }))
      }
      const init = { bubbles: true, cancelable: true }
      element.dispatchEvent(
        event === 'paste'
          ? new ClipboardEvent('paste', { ...init, clipboardData: data })
          : new DragEvent('drop', { ...init, dataTransfer: data }),
      )
    },
    { event, contents },
  )
  expect((await response).status()).toBe(200)
}

test('photos pasted or dropped anywhere are added like chosen ones', async ({ page }) => {
  await openComposer(page)
  await caption(page, 'Pasted and dropped')
  await transfer(page, 'paste', [photo])
  await loadedImages(page, '#composer-media img', 1)
  // Dragging files over the page says they can be dropped anywhere, until they are.
  const overlay = page.getByText('Drop photos to add them')
  await expect(overlay).toBeHidden()
  await page.locator('h1').evaluate((element) => {
    const data = new DataTransfer()
    data.items.add(new File(['photo'], 'photo.jpg', { type: 'image/jpeg' }))
    element.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: data }))
  })
  await expect(overlay).toBeVisible()
  await transfer(page, 'drop', [secondPhoto])
  await expect(overlay).toBeHidden()
  await loadedImages(page, '#composer-media img', 2)
  await expect(page.getByLabel('Caption', { exact: true })).toHaveValue('Pasted and dropped')
  await publish(page)
  await loadedImages(page, 'main article .carousel-inline img', 2)
})

test('Post waits for an upload to finish', async ({ page }) => {
  await openComposer(page)
  const held = Promise.withResolvers<void>()
  await page.route('**/admin/posts/media', async (route) => {
    await held.promise
    await route.continue()
  })
  await page.getByLabel('Add photos', { exact: true }).setInputFiles(photo)
  await expect(page.getByRole('status').filter({ hasText: 'Uploading' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeDisabled()
  held.resolve()
  await loadedImages(page, '#composer-media img', 1)
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeEnabled()
  await publish(page)
  await loadedImages(page, 'main article .carousel-inline img', 1)
})

test('a video and its poster publish with playable public media', async ({ page }) => {
  await openComposer(page)
  await caption(page, 'Flower video')
  await upload(page, 'Add a video', video)
  await expect(page.getByRole('button', { name: 'Markdown' })).toBeDisabled()
  await expect(page.locator('#composer-media video')).toHaveAttribute('src', /flower.mp4/)
  await expect(page.locator('#composer-media video')).toHaveAttribute('poster', /poster.jpg/)
  // With a video, the photo button adds its poster.
  await upload(page, 'Add photos', photo)
  await expect(page.locator('#composer-media video')).toHaveAttribute('poster', /hike-1.jpg/)
  await publish(page)
  await expect(page.locator('main video')).toHaveAttribute('poster', /hike-1.jpg/)
  await expect
    .poll(() =>
      page
        .locator('main video')
        .evaluate((element) => (element instanceof HTMLVideoElement ? element.readyState : 0)),
    )
    .toBeGreaterThanOrEqual(1)
})

test('an empty post is refused, and posts once it’s written', async ({ page }) => {
  await openComposer(page)
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Write something')
  await caption(page, 'Now there is content')
  await publish(page)
})

test('an edit changes nothing until it’s saved, and × goes back to /admin/posts', async ({
  page,
}) => {
  await openComposer(page)
  await caption(page, 'Before the edit')
  await upload(page, 'Add photos', [photo, secondPhoto])
  await publish(page)
  const post = page.url()

  await page.goto(`${new URL(post).pathname.replace('/posts/', '/admin/posts/')}/edit`)
  await expect(page.getByRole('heading', { name: 'Edit Post' })).toBeVisible()
  await expect(page.getByLabel('Caption', { exact: true })).toHaveValue('Before the edit')
  await loadedImages(page, '#composer-media img', 2)
  await caption(page, 'After the edit')
  await page.getByRole('button', { name: 'Remove hike-2.jpg', exact: true }).click()
  await loadedImages(page, '#composer-media img', 1)
  // Closing it leaves the post as it was.
  await page.getByRole('button', { name: 'Revert changes', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/posts$/)
  await page.goto(post)
  await expect(page.locator('main')).toContainText('Before the edit')
  await loadedImages(page, 'main article .carousel-inline img', 2)

  await page.goto(`${new URL(post).pathname.replace('/posts/', '/admin/posts/')}/edit`)
  await caption(page, 'After the edit')
  await page.getByRole('button', { name: 'Remove hike-2.jpg', exact: true }).click()
  await loadedImages(page, '#composer-media img', 1)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(post)
  await expect(page.locator('main')).toContainText('After the edit')
  await loadedImages(page, 'main article .carousel-inline img', 1)
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  test('the form publishes text and a chosen photo', async ({ page }) => {
    await page.goto(composePath)
    await page.getByLabel('Caption', { exact: true }).fill('Plain HTML publication')
    await page.getByLabel('Add photos', { exact: true }).setInputFiles(photo)
    await publish(page)
    await expect(page.locator('main')).toContainText('Plain HTML publication')
    await loadedImages(page, 'main article .carousel-inline img', 1)
  })
})

test('Markdown keeps one draft, previews it in full and links long posts from the feed', async ({
  page,
  browser,
}) => {
  await openComposer(page)
  const toggle = page.getByRole('button', { name: 'Markdown' })
  const input = page.getByRole('textbox', { name: 'Markdown' })
  const preview = page.locator('#composer-preview')
  await caption(page, 'Field notes')
  await toggle.click()
  await expect(input).toBeFocused()
  await expect(preview.locator('h1')).toHaveText('Field notes')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Add photos')).toBeEnabled()
  await expect(page.getByLabel('Add a video')).toBeDisabled()
  await input.fill('')
  await input.press('Backspace')
  await expect(page.locator('.title-prefix')).toBeVisible()
  await input.fill('Field notes\n\nA **short** post.')
  await expect(preview.locator('strong')).toHaveText('short')
  await toggle.click()
  await expect(preview.locator('.caption')).toContainText('A **short** post.')
  await expect(page.getByLabel('Add photos')).toBeEnabled()
  await expect(page.getByLabel('Add a video')).toBeEnabled()
  await upload(page, 'Add photos', photo)
  await expect(toggle).toBeDisabled()
  await page.getByRole('button', { name: 'Remove hike-1.jpg' }).click()
  await expect(toggle).toBeEnabled()
  await toggle.click()
  await expect(preview.locator('strong')).toHaveText('short')
  await publish(page)
  const url = page.url()
  await page.goto('/')
  await expect(page.locator('.excerpt h2')).toHaveText('Field notes')
  await expect(page.getByText('Show more')).toBeHidden()
  await page.goto(url.replace('/posts/', '/admin/posts/') + '/edit')
  await expect(page.getByLabel('Add photos')).toBeEnabled()
  await expect(input).toHaveValue('Field notes\n\nA **short** post.')
  const draft =
    'Field notes\n\n[Yesterday](earlier)\n\n' + 'A line about the walk.\n'.repeat(22) + '## The end'
  // Paste the draft in one edit so a trailing preview request can’t race Save.
  await input.selectText()
  await page.keyboard.insertText(draft)
  await expect(preview.locator('h2')).toHaveText('The end')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(url)
  await page.goto('/')
  await expect(page.locator('.excerpt')).toHaveClass(/clipped/)
  const excerpt = page.locator('.excerpt .markdown')
  await expect(excerpt.locator('h3')).toHaveText('The end')
  await expect(excerpt).toHaveCSS('max-height', '640px')
  expect(await excerpt.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  const link = excerpt.getByRole('link', { name: 'Yesterday' })
  await expect(link).toHaveAttribute('href', new URL('earlier', url).href)
  await link.focus()
  // Wait for the resize handler to run while :focus-within still expands the excerpt.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => window.dispatchEvent(new Event('resize')))
  await link.blur()
  await expect(page.getByRole('link', { name: 'Show more' })).toBeVisible()
  const reader = await browser.newPage({ javaScriptEnabled: false })
  try {
    await reader.goto(page.url())
    const full = reader.locator('.excerpt .markdown')
    expect(await full.evaluate((el) => el.scrollHeight === el.clientHeight)).toBe(true)
  } finally {
    await reader.close()
  }
  await page.getByRole('link', { name: 'Show more' }).click()
  await expect(page).toHaveURL(url)
  await expect(page.locator('.post-page h1')).toHaveText('Field notes')
  await expect(page.locator('.post-page h2')).toHaveText('The end')
  await expect(page.locator('.excerpt')).toHaveCount(0)
})

test('Markdown uploads use relative names, fill existing images and give pastes fresh names', async ({
  page,
}) => {
  await openComposer(page)
  await page.getByRole('button', { name: 'Markdown' }).click()
  const input = page.getByRole('textbox', { name: 'Markdown' })
  const draft = 'Field notes\n\n![The trail](./hike-1.jpg)\n\nAbove the clouds.'
  await input.fill(draft)
  await expect(page.locator('.markdown')).toContainText('The trail')
  await upload(page, 'Add photos', photo)
  await loadedImages(page, '.markdown img', 1)
  await expect(input).toHaveValue(draft)
  await expect(page.getByRole('img', { name: 'The trail' })).toHaveAttribute(
    'src',
    /^\/admin\/posts\/\w+\/files\/hike-1.jpg$/,
  )
  await transfer(page, 'drop', [secondPhoto])
  const dropped = draft + '\n\n![hike-2.jpg](hike-2.jpg)'
  await expect(input).toHaveValue(dropped)
  await loadedImages(page, '.markdown img', 2)
  await transfer(page, 'paste', [photo])
  await loadedImages(page, '.markdown img', 3)
  const written = await input.inputValue()
  expect(written.slice(dropped.length)).toMatch(/^\n\n!\[([a-z0-9]{10}\.jpg)\]\(\1\)$/)
  await expect(page.getByLabel('Add a video')).toBeDisabled()
  await publish(page)
  const url = page.url()
  await loadedImages(page, '.markdown img', 3)
  await expect(page.getByRole('img', { name: 'The trail' })).toHaveJSProperty(
    'src',
    url + '/hike-1.jpg',
  )
  await page.goto('/')
  await loadedImages(page, '.markdown img', 3)
  await page.goto(url.replace('/posts/', '/admin/posts/') + '/edit')
  await expect(input).toHaveValue(written)
  await loadedImages(page, '.markdown img', 3)
})

test('Markdown checks references added or removed during an upload', async ({ page }) => {
  await openComposer(page)
  await page.getByRole('button', { name: 'Markdown' }).click()
  const input = page.getByRole('textbox', { name: 'Markdown' })
  await input.fill('First\n\n![Old caption](hike-2.jpg)')
  const held = Promise.withResolvers<void>()
  await page.route('**/admin/posts/media', async (route) => {
    await held.promise
    await route.continue()
  })
  await page.getByLabel('Add photos').setInputFiles([photo, secondPhoto])
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeDisabled()
  const edited = 'First and second\n\n![My caption](hike-1.jpg)'
  await input.fill(edited)
  held.resolve()
  await expect(input).toHaveValue(edited + '\n\n![hike-2.jpg](hike-2.jpg)')
  await expect(page.locator('.markdown h1')).toHaveText('First and second')
  await loadedImages(page, '.markdown img', 2)
  await expect(page.getByRole('img', { name: 'My caption' })).toBeVisible()
})

test('a late preview cannot append a duplicate image after a matching edit', async ({ page }) => {
  await openComposer(page)
  await page.getByRole('button', { name: 'Markdown' }).click()
  const input = page.getByRole('textbox', { name: 'Markdown' })
  await input.fill('Notes')
  await expect(page.locator('.markdown h1')).toHaveText('Notes')
  const pending = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let pendingSeen = false
  await page.route('**/admin/posts/preview', async (route) => {
    if (route.request().postData()?.includes('pending_image') && !pendingSeen) {
      pendingSeen = true
      const response = await route.fetch()
      pending.resolve()
      await release.promise
      await route.fulfill({ response })
    } else await route.continue()
  })
  await upload(page, 'Add photos', photo)
  await pending.promise
  const edited = 'Notes\n\n![My caption](hike-1.jpg)'
  await input.fill(edited)
  release.resolve()
  await expect(page.getByRole('img', { name: 'My caption' })).toBeVisible()
  await expect(page.locator('input[name=pending_image]')).toHaveCount(0)
  await expect(input).toHaveValue(edited)
})

test('pasted Markdown keeps HTML inert in preview, post, feed and editor', async ({ page }) => {
  await openComposer(page)
  await page.getByRole('button', { name: 'Markdown' }).click()
  await page.route('https://images.example/picture.jpg', (route) => route.fulfill({ path: photo }))
  const draft = [
    'A **title**',
    '<script>example()</script>',
    '<span data-init="example()">Plain text</span>',
    '![Illustration](https://images.example/picture.jpg)',
    '[Unsupported](javascript:example()) and [Allowed](https://example.org/)',
    '</textarea> still writing',
  ].join('\n\n')
  const input = page.getByRole('textbox', { name: 'Markdown' })
  await input.fill(draft)
  const check = async () => {
    const content = page.locator('.markdown[data-ignore]')
    await expect(content).toContainText('<script>example()</script>')
    await expect(content).toContainText('</textarea> still writing')
    await expect(content.locator('script, [data-init]')).toHaveCount(0)
    await loadedImages(page, '.markdown img', 1)
    const illustration = content.getByRole('img', { name: 'Illustration' })
    await expect(illustration).toHaveAttribute('src', 'https://images.example/picture.jpg')
    await expect(illustration).not.toHaveCSS('border-radius', '0px')
    await expect(content.locator('a')).toHaveCount(1)
    await expect(content.locator('a')).toHaveAttribute('href', 'https://example.org/')
  }
  await check()
  await publish(page)
  const url = page.url()
  await check()
  await page.goto('/')
  await check()
  await page.goto(url.replace('/posts/', '/admin/posts/') + '/edit')
  await expect(input).toHaveValue(draft)
  await check()
})

test('the feed shows more when a late image makes the post taller', async ({ page }) => {
  const src = 'https://images.example/portrait.svg'
  await page.route(src, (route) => route.fulfill({ path: photo }))
  await openComposer(page)
  await page.getByRole('button', { name: 'Markdown' }).click()
  await page.getByRole('textbox', { name: 'Markdown' }).fill(`Notes\n\n![Portrait](${src})`)
  await loadedImages(page, '.markdown img', 1)
  await publish(page)

  const image = Promise.withResolvers<void>()
  await page.route(src, async (route) => {
    await image.promise
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="2000"/>',
    })
  })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).not.toHaveAttribute('data-nonce')
  await expect(page.locator('.excerpt img')).toHaveAttribute('src', src)
  await expect(page.getByText('Show more')).toBeHidden()
  image.resolve()
  await expect(page.getByText('Show more')).toBeVisible()
})
