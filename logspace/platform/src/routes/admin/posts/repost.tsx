import { Effect, Schema } from 'effect'
import { HttpRouter } from 'effect/http'

import { BufferIntegration } from '../../../data/buffer/buffer.ts'
import { Platform, platformHistory, repost, repostOptions } from '../../../data/posts/repost.ts'
import { readForm } from '../../../lib/http/forms.ts'
import { param, requestUrl } from '../../../lib/http/pages.ts'
import { notFound, patch } from '../../../lib/http/responses.ts'
import { RepostDialogs, RepostItems, RepostResult } from '../../post/actions.tsx'
import { SocialLinks } from '../../post/page.tsx'
import { adminOnly } from '../admin.tsx'

const menu = adminOnly(() =>
  Effect.gen(function* () {
    let id = yield* param('id')
    let options = yield* repostOptions(id)
    if (!options) return notFound()
    return patch(
      ['repost-dialogs', <RepostDialogs id={id} choices={options.choices} />],
      ['repost-items', <RepostItems choices={options.choices} />],
      ['social-links', <SocialLinks id={id} rows={options.receipts} />],
    )
  }),
)

// Only the confirmation POST can start a delivery. Status reads also refresh
// the timestamp icons, which continue updating if the dialog closes early.
const delivery = (submit: boolean) =>
  adminOnly(() =>
    Effect.gen(function* () {
      let id = yield* param('id')
      let service = yield* param('service')
      if (!Schema.is(Platform)(service)) return notFound()
      let error: string | undefined
      let attempt: string | null
      if (submit) {
        let account = (yield* readForm(4096)).get('account')
        if (typeof account !== 'string') return notFound()
        let result = yield* Effect.result(repost(id, service, account))
        if (result._tag === 'Failure') {
          error = result.failure.message
          attempt = null
        } else attempt = String(result.success)
      } else attempt = (yield* requestUrl).searchParams.get('attempt')
      let rows = yield* (yield* BufferIntegration).receipts(id)
      // Another tab may have started a new delivery since our last poll.
      let receipt = platformHistory(rows, service).find((row) => String(row.started_at) === attempt)
      if (!receipt) error ??= 'This delivery is no longer available. Reopen the menu to check.'
      return patch(
        [
          'repost-' + service + '-body',
          <RepostResult id={id} service={service} receipt={receipt} error={error} />,
        ],
        [
          'social-links',
          <SocialLinks id={id} rows={rows} refresh={!!error || !receipt?.pending} />,
        ],
      )
    }),
  )

export const RepostRoutes = HttpRouter.addAll([
  HttpRouter.route('GET', '/admin/posts/:id/repost', menu),
  HttpRouter.route('POST', '/admin/posts/:id/repost/:service', delivery(true)),
  HttpRouter.route('GET', '/admin/posts/:id/repost/:service', delivery(false)),
])
