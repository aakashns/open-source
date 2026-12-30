import type { Html } from '#jsx/jsx-runtime'
import { stylesheet } from './stylesheet.ts'
import { platformLabel } from '../data/buffer/post.ts'
import css from './buffer.css' with { type: 'text' }

export const BUFFER_STYLES = stylesheet(css)

export function PlatformIcon({ service }: { service: string }): Html {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {service === 'twitter' ? (
        <path
          fill-rule="evenodd"
          d="M2 2h6.5l5.2 7L20 2h2l-7.4 8.3L22.8 22h-6.5l-5.8-8L3.4 22H1.3l8.2-9.3L2 2Zm3 1.5 12.1 17h2.7L7.7 3.5Z"
        />
      ) : service === 'instagram' ? (
        <>
          <rect
            x="2"
            y="2"
            width="20"
            height="20"
            rx="6"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          />
          <circle cx="12" cy="12" r="4.6" fill="none" stroke="currentColor" stroke-width="2" />
          <circle cx="18" cy="6" r="1.3" />
        </>
      ) : service === 'substack' || service === 'substack-article' ? (
        <path d="M2 1h20v2H2zm0 4h20v2H2zm0 4h20v14l-10-6-10 6z" />
      ) : (
        <circle cx="12" cy="12" r="6" />
      )}
    </svg>
  )
}

export function BufferAccount({ service, name }: { service: string; name: string }): Html {
  return (
    <span class="buffer-account">
      <PlatformIcon service={service} />
      <span>
        {service === 'substack-article' ? (
          <>
            Substack <span class="muted">{name}.substack.com</span>
          </>
        ) : (
          <>
            {platformLabel(service)}{' '}
            <span class="muted">{name.startsWith('@') ? name : '@' + name}</span>
          </>
        )}
      </span>
    </span>
  )
}
