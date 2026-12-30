// GraphQL fixtures shared by the browser server and route tests.
export function channel(service: string) {
  return {
    organizationId: 'org',
    id: service + '-id',
    name: 'mira',
    service,
    type: service === 'instagram' ? 'business' : 'profile',
    isLocked: false,
    isDisconnected: false,
    metadata: null,
  }
}
export const accounts = ['twitter', 'instagram', 'substack'].map(channel)
export const organizations = { account: { organizations: [{ id: 'org' }] } }
export const success = (status = 'sent', channelId = 'twitter-id') => ({
  createPost: {
    __typename: 'PostActionSuccess',
    post: {
      id: 'remote-post',
      status,
      error: null,
      externalLink:
        status !== 'sent'
          ? null
          : channelId === 'instagram-id'
            ? 'https://www.instagram.com/p/example/'
            : 'https://x.com/mira/status/123',
    },
  },
})
