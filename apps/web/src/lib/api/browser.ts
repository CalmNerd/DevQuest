import { createApiClient } from '@devquest/api-client'

/** Typed API client for client components: same-origin through the /api/v1 proxy. */
export const browserApi = createApiClient({ baseUrl: '', prefix: '/api/v1' })
