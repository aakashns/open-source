import type { Html } from '#jsx/jsx-runtime'
import { PlatformIcon } from '../../components/buffer.tsx'
import { IS_SHARED, SHARE } from '../../components/controls.tsx'
import { CheckIcon, DotsThreeIcon, ShareIcon } from '../../components/icons.tsx'
import { Button } from '../../components/ui/button.tsx'
import {
  DIALOG_STYLES,
  DialogClose,
  DialogContent,
  DialogFooter,
} from '../../components/ui/dialog.tsx'
import {
  DROPDOWN_MENU_STYLES,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx'
import { NATIVE_SELECT_STYLES, NativeSelect } from '../../components/ui/native-select.tsx'
import type { ShareReceipt } from '../../data/buffer/buffer.ts'
import { PLATFORMS, type Platform, type RepostChoice } from '../../data/posts/repost.ts'
import { urls } from '../../lib/urls.ts'

export const POST_ACTION_STYLES = DROPDOWN_MENU_STYLES + DIALOG_STYLES + NATIVE_SELECT_STYLES
const labels = { instagram: 'Instagram', twitter: 'Twitter', substack: 'Substack' }

// The public page knows only the login hint. Load private choices with the
// /admin session on opening, including after a delivery or a change of account.
export function PostActions({ id, siteUrl }: { id: string; siteUrl: string }): Html {
  let url = siteUrl + urls.post(id)
  return (
    <>
      <DropdownMenuTrigger
        menu="post-actions"
        variant="ghost"
        size="icon-lg"
        aria-label="Post actions"
        class="share-button"
        data-url={url}
        data-class:copied={IS_SHARED}
        data-attr:aria-label={`${IS_SHARED} ? 'Link copied' : 'Post actions'`}
      >
        <span class="share-icon">
          <DotsThreeIcon />
        </span>
        <CheckIcon class="check-icon" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        id="post-actions"
        data-src={urls.admin.repostMenu(id)}
        data-indicator:_loadingactions
        data-on:beforetoggle="evt.newState === 'open' && @get(el.dataset.src)"
      >
        <DropdownMenuItem data-url={url} data-on:click={SHARE}>
          <ShareIcon /> Share
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <RepostItems />
      </DropdownMenuContent>
      <div id="repost-dialogs" />
    </>
  )
}

export function RepostItems({ choices }: { choices?: RepostChoice[] }): Html {
  return (
    <div id="repost-items">
      {PLATFORMS.map((service) => {
        let choice = choices?.find((item) => item.service === service)
        let enabled = !!choice?.accounts.length
        return (
          <DropdownMenuItem
            disabled={!enabled}
            {...(enabled
              ? {
                  command: 'show-modal',
                  commandfor: 'repost-' + service,
                  'data-attr:disabled': '$_loadingactions || $_posting',
                }
              : {})}
          >
            <PlatformIcon service={service} />
            <span>
              Post to {labels[service]}
              {choice?.reason ? <small>{choice.reason}</small> : null}
            </span>
          </DropdownMenuItem>
        )
      })}
    </div>
  )
}

export function RepostDialogs({ id, choices }: { id: string; choices: RepostChoice[] }): Html {
  return (
    <div id="repost-dialogs" data-signals="{_posting: false}">
      {choices.map(({ service, accounts, article, published, previousLink, uncertain }) => {
        let [first] = accounts
        if (!first) return null
        let repeat = published || uncertain
        let prompt = repeat ? 'Post again as' : 'Post as'
        if (article) prompt = repeat ? 'Publish this article again on' : 'Publish this article on'
        else if (service === 'substack')
          prompt = repeat ? 'Post another Substack Note as' : 'Post a Substack Note as'
        let dialog = 'repost-' + service
        let action = urls.admin.repost(id, service)
        return (
          <DialogContent id={dialog} title={'Post to ' + labels[service]}>
            <form
              id={dialog + '-body'}
              method="post"
              action={action}
              data-on:submit__prevent="@post(el.action, {contentType: 'form'})"
              data-indicator:_posting
            >
              {published ? (
                <p>
                  This was already posted to {labels[service]}.
                  {previousLink ? (
                    <a
                      class="text-link previous-post"
                      href={previousLink}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {previousLink}
                    </a>
                  ) : null}
                </p>
              ) : null}
              {uncertain ? (
                <p>The last delivery is unconfirmed. Posting again may create a duplicate.</p>
              ) : null}
              {accounts.length === 1 ? (
                <>
                  <input type="hidden" name="account" value={first.value} />
                  <p>
                    {prompt} <strong data-ignore>{first.label}</strong>
                    {article ? ' and email all Substack subscribers?' : '?'}
                  </p>
                </>
              ) : (
                <label>
                  {prompt}
                  <NativeSelect name="account" required>
                    {accounts.map((account) => (
                      <option value={account.value}>{account.label}</option>
                    ))}
                  </NativeSelect>
                </label>
              )}
              <DialogFooter>
                <DialogClose
                  dialog={dialog}
                  variant="outline"
                  autofocus
                  data-attr:disabled="$_posting"
                >
                  Cancel
                </DialogClose>
                <Button
                  type="submit"
                  data-attr:disabled="$_posting"
                  data-text={
                    repeat
                      ? "$_posting ? 'Posting…' : 'Post again'"
                      : "$_posting ? 'Posting…' : 'Post'"
                  }
                >
                  {repeat ? 'Post again' : 'Post'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )
      })}
    </div>
  )
}

export function RepostResult({
  id,
  service,
  receipt,
  error,
}: {
  id: string
  service: Platform
  receipt: ShareReceipt | undefined
  error: string | undefined
}): Html {
  let dialog = 'repost-' + service
  let link = receipt?.external_link
  const pending = !error && receipt?.pending
  let posted = link || receipt?.result === 'Published'
  return (
    <div
      id={dialog + '-body'}
      {...(pending
        ? {
            'data-src': urls.admin.repost(id, service) + '?attempt=' + receipt.started_at,
            'data-init__delay.1500ms': '@get(el.dataset.src)',
          }
        : {})}
    >
      <div role="status">
        <p data-ignore>
          {error ??
            (posted
              ? 'Posted to ' + labels[service] + '.'
              : pending
                ? 'Posting…'
                : (receipt?.result ?? 'Delivery unavailable.'))}
        </p>
        {!error && link ? (
          <a class="text-link" href={link} target="_blank" rel="noopener noreferrer">
            {link}
          </a>
        ) : null}
        {!error && posted && !link ? (
          <p>{pending ? 'Waiting for a link…' : 'No link was returned.'}</p>
        ) : null}
      </div>
      <DialogFooter>
        <DialogClose dialog={dialog}>Done</DialogClose>
      </DialogFooter>
    </div>
  )
}
