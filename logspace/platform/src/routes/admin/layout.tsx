import type { Child, Html } from '#jsx/jsx-runtime'

import { Document, type PageContext } from '../../components/document.tsx'
import { stylesheet } from '../../components/stylesheet.ts'
import { Button } from '../../components/ui/button.tsx'
import { urls } from '../../lib/urls.ts'
import css from './layout.css' with { type: 'text' }

const ADMIN_STYLES = stylesheet(css)

// An admin page is kept out of search results, with the admin styles and then its own.
export function AdminPage(props: {
  page: PageContext
  path: string
  title: string
  styles: string
  children: Child
}): Html {
  let { page, path, title, styles, children } = props
  return (
    <Document page={page} meta={{ path, title, noindex: true }} styles={ADMIN_STYLES + styles}>
      {children}
    </Document>
  )
}

// Manage Site is the admin landing page once setup is complete. Until then it's Branding.
export function AdminLandingHeading({ title }: { title: string }): Html {
  return (
    <div class="admin-heading">
      <h1 class="page-title">{title}</h1>
      <form method="post" action={urls.admin.logout()}>
        <Button type="submit" variant="link" size="sm">
          Log out
        </Button>
      </form>
    </div>
  )
}

// An admin page that only says something, like why a request failed.
export function AdminMessage(props: { title: string; children: Child }): Html {
  return (
    <section class="admin-page">
      <h1 class="page-title">{props.title}</h1>
      <p>{props.children}</p>
    </section>
  )
}

// The link back to /admin, above the title of the page of one of its parts.
export function BackLink(): Html {
  return (
    <Button href={urls.admin.index()} variant="ghost" size="sm" class="back-link">
      ← Manage Site
    </Button>
  )
}
