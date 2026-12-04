'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Loader2, LogOutIcon } from 'lucide-react'
import type { MeUser } from '@devquest/contracts'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { browserApi } from '@/lib/api/browser'

interface UserProfileProps {
  user: MeUser
  onLogout?: () => void
  className?: string
}

export function UserProfile({ user, onLogout, className = '' }: UserProfileProps) {
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const handleLogout = async () => {
    setIsLoggingOut(true)
    try {
      await browserApi.call('logout')
      onLogout?.()
      window.location.href = '/'
    } catch (error) {
      console.error('Sign out failed', error)
      setIsLoggingOut(false)
    }
  }

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <Button asChild variant="ghost" className="relative h-8 w-8 rounded-full p-0">
        <Link href="/me" aria-label="Your dashboard">
          <Avatar className="h-8 w-8">
            {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
            <AvatarFallback>{(user.name ?? user.login).charAt(0).toUpperCase()}</AvatarFallback>
          </Avatar>
        </Link>
      </Button>
      <Button onClick={handleLogout} disabled={isLoggingOut} variant="ghost" aria-label="Sign out">
        {isLoggingOut ? <Loader2 className="animate-spin" /> : <LogOutIcon className="h-4 w-4" />}
      </Button>
    </div>
  )
}
