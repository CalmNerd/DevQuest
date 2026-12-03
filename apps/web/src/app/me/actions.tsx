'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { browserApi } from '@/lib/api/browser'

export function RefreshButton() {
  const router = useRouter()
  const [state, setState] = useState<'idle' | 'busy' | 'queued' | 'cooldown'>('idle')
  return (
    <Button
      variant="outline"
      disabled={state === 'busy'}
      onClick={async () => {
        setState('busy')
        const { queued } = await browserApi.call('meSync')
        setState(queued ? 'queued' : 'cooldown')
        setTimeout(() => router.refresh(), 5000)
      }}
    >
      {state === 'queued' ? 'Sync queued' : state === 'cooldown' ? 'Synced recently' : 'Refresh'}
    </Button>
  )
}

export function SignOutButton() {
  return (
    <Button
      variant="ghost"
      onClick={async () => {
        await browserApi.call('logout')
        window.location.href = '/'
      }}
    >
      Sign out
    </Button>
  )
}
