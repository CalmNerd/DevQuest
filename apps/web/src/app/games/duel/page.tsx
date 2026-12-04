import Link from 'next/link'
import Header from '@/components/layout/Header'
import { DuelClient } from './duel-client'

export const dynamic = 'force-dynamic'

export default function DuelPage() {
  return (
    <>
      <Header />
      <main className="container mx-auto max-w-3xl space-y-4 px-4 py-10">
        <Link className="text-sm text-muted-foreground hover:underline" href="/games">
          ← Games
        </Link>
        <DuelClient />
      </main>
    </>
  )
}
