'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { MeUser } from '@devquest/contracts'
import { ApiError } from '@devquest/api-client'
import { Button } from '@/components/ui/button'
import { browserApi } from '@/lib/api/browser'
import { UserProfile } from './UserProfile'

/** Header slot: the signed-in user from /api/v1/me, or a sign-in button. */
export function AuthSection() {
  const router = useRouter()
  const [user, setUser] = useState<MeUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let live = true
    browserApi
      .call('me')
      .then(({ user }) => live && setUser(user))
      .catch((error) => {
        if (!(error instanceof ApiError)) console.error('Could not load the signed-in user', error)
      })
      .finally(() => live && setIsLoading(false))
    return () => {
      live = false
    }
  }, [])

  if (isLoading) {
    return (
      <div className="flex items-center space-x-2">
        <div className="h-8 w-8 animate-pulse rounded-full bg-muted" />
        <div className="h-4 w-20 animate-pulse rounded bg-muted" />
      </div>
    )
  }

  if (user) return <UserProfile user={user} onLogout={() => setUser(null)} />

  return (
    <Button variant="outline" onClick={() => router.push('/onboarding')} className="cursor-pointer">
      Sign in
    </Button>
  )
}
