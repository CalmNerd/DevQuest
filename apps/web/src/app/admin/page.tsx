import { ApiError } from '@devquest/api-client'
import { serverApi } from '@/lib/api/server'
import { AdminLogin } from '@/components/admin/AdminLogin'
import { AdminPanel } from './panel'

export const dynamic = 'force-dynamic'

/** Operations console: job runs, manual job triggers and feature flags, all from the API. */
export default async function AdminPage() {
  const api = serverApi()
  try {
    const [{ jobs, runs }, { flags }] = await Promise.all([api.call('adminJobs'), api.call('adminFlags')])
    return <AdminPanel jobs={jobs} runs={runs} flags={flags} />
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      return <AdminLogin signedIn={error.status === 403} />
    }
    throw error
  }
}
