// The site's branding, at /admin/branding: its title, URL, introduction, and images.
import { Effect, Struct } from 'effect'
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http'

import type { Html } from '#jsx/jsx-runtime'
import { Navbar } from '../../../components/document.tsx'
import { SiteConfigCommands } from '../../../data/site/commands.ts'
import { SiteConfigQueries } from '../../../data/site/queries.ts'
import {
  BRANDING_SECTIONS,
  type BrandingSection,
  isSiteConfigured,
  SITE_IMAGE_KINDS,
  type SiteConfigIssue,
  type SiteImageKind,
  type SiteText,
} from '../../../data/site/site.ts'
import { subscriptionsStatus } from '../../../data/site/subscriptions.ts'
import { readForm, UPLOAD_TOO_LARGE_MESSAGE } from '../../../lib/http/forms.ts'
import { requestUrl } from '../../../lib/http/pages.ts'
import { redirect, textResponse } from '../../../lib/http/responses.ts'
import { AdminAuth } from '../../../lib/http/admin-session.ts'
import { urls } from '../../../lib/urls.ts'
import { adminOnly, adminPage } from '../admin.tsx'
import {
  BRANDING_PAGE_STYLES,
  BrandingFeedback,
  BrandingForm,
  BrandingIntro,
  BrandingPage,
} from './page.tsx'

function isSection(value: string | undefined): value is BrandingSection {
  return value !== undefined && Object.hasOwn(BRANDING_SECTIONS, value)
}

// Replace just the submitted form (or its feedback), preserving drafts in the others.
function patch(html: Html) {
  return HttpServerResponse.text(html.value, {
    contentType: 'text/html; charset=utf-8',
    headers: { 'Datastar-Mode': 'replace' },
  })
}

const brandingPage = (options: {
  section?: BrandingSection | undefined
  submitted?: SiteText
  issues?: readonly SiteConfigIssue[]
  saved?: BrandingSection | undefined
  partial?: boolean
}) =>
  Effect.gen(function* () {
    let { section, submitted, issues, saved, partial } = options
    if (partial && section && issues)
      return patch(<BrandingFeedback section={section} issues={issues} />)
    const config = yield* (yield* SiteConfigQueries).saved
    let values: SiteText = {
      siteTitle: config.siteTitle ?? '',
      // Most likely where the site is being set up. Behind the proxy (TRUST_PROXY), the
      // request's origin is the public one.
      siteUrl: config.siteUrl ?? (yield* requestUrl).origin,
      siteDescription: config.siteDescription ?? '',
      heroHeading: config.heroHeading,
      heroSubheading: config.heroSubheading,
      aboutEnabled: config.aboutEnabled,
      aboutText: config.aboutText,
      bannerImageAlt: config.bannerImageAlt,
    }
    if (submitted)
      Object.assign(
        values,
        section ? Struct.pick(submitted, BRANDING_SECTIONS[section].text) : submitted,
      )
    const configured = isSiteConfigured(config)
    if (partial && section) {
      return patch(
        <>
          <BrandingForm section={section} values={values} images={config} saved={saved} />
          {section === 'site' ? <BrandingIntro unconfigured={!configured} /> : null}
          {configured && section === 'site' ? (
            <Navbar
              site={config}
              configured
              canSubscribe={(yield* subscriptionsStatus)._tag === 'Open'}
              admin
            />
          ) : null}
        </>,
      )
    }
    return yield* adminPage(
      'Branding',
      <BrandingPage
        values={values}
        images={config}
        saved={saved}
        issues={issues}
        unconfigured={!configured}
      />,
      { styles: BRANDING_PAGE_STYLES, status: issues ? 400 : 200 },
    )
  })

const showBranding = adminOnly((session) =>
  Effect.gen(function* () {
    let auth = yield* AdminAuth
    let response = yield* brandingPage({
      saved: isSection(session.flash) ? session.flash : undefined,
    })
    // The note that the settings were saved is shown once.
    let { flash, ...read } = session
    return flash ? auth.saveSession(response, read) : response
  }),
)

const saveBranding = adminOnly((session) =>
  Effect.gen(function* () {
    // Setup scripts still submit all settings in one request without a section.
    let section = (yield* requestUrl).searchParams.get('section') ?? undefined
    if (section !== undefined && !isSection(section)) return textResponse('Unknown section', 400)
    let partial =
      !!section &&
      (yield* HttpServerRequest.HttpServerRequest).headers['datastar-request'] === 'true'
    let submission = yield* Effect.result(readForm())
    if (submission._tag === 'Failure') {
      if (partial && section && submission.failure._tag === 'UploadTooLarge') {
        return patch(
          <BrandingFeedback section={section} issues={[{ message: UPLOAD_TOO_LARGE_MESSAGE }]} />,
        )
      }
      return yield* submission.failure
    }
    let form = submission.success
    let values = readConfigForm(form)
    let uploads: Partial<Record<SiteImageKind, File>> = {}
    let removals: SiteImageKind[] = []
    for (let kind of SITE_IMAGE_KINDS) {
      let upload = form.get(kind)
      // A file input left empty sends an empty file.
      if (typeof upload !== 'string' && upload !== null && upload.size > 0) uploads[kind] = upload
      else if (form.get(`${kind}Remove`) !== null) removals.push(kind)
    }
    let result = yield* Effect.result(
      (yield* SiteConfigCommands).update(values, uploads, removals, section),
    )
    if (result._tag === 'Failure') {
      return yield* brandingPage({
        section,
        partial,
        submitted: values,
        issues: result.failure.issues,
      })
    }
    if (partial) return yield* brandingPage({ section, saved: section, partial })
    let location = urls.admin.branding() + (section ? '#' + section : '')
    return (yield* AdminAuth).saveSession(redirect(location, 303), {
      ...session,
      flash: section ?? 'site',
    })
  }),
)

// Only the About page keeps line breaks.
function readConfigForm(form: FormData): SiteText {
  let about = form.get('aboutText')
  let text = (name: keyof SiteText) => {
    let value = form.get(name)
    return typeof value === 'string' ? value.replace(/\s*[\r\n]+\s*/g, ' ').trim() : ''
  }
  return {
    siteTitle: text('siteTitle'),
    siteUrl: text('siteUrl').replace(/\/+$/, ''),
    siteDescription: text('siteDescription'),
    heroHeading: text('heroHeading'),
    heroSubheading: text('heroSubheading'),
    aboutEnabled: form.get('aboutEnabled') === 'on' ? 'on' : '',
    aboutText: typeof about === 'string' ? about.trim().replaceAll('\r\n', '\n') : '',
    bannerImageAlt: text('bannerImageAlt'),
  }
}

export const BrandingRoutes = HttpRouter.addAll([
  HttpRouter.route('GET', '/admin/branding', showBranding),
  HttpRouter.route('POST', '/admin/branding', saveBranding),
])
