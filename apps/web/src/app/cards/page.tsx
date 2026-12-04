import type { Metadata } from 'next'
import Header from '@/components/layout/Header'
import { viewer } from '@/lib/api/guards'
import { CardBuilder } from './card-builder'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Share cards · DevQuest' }

/** Share cards: build README cards for any GitHub user, your own by default when signed in. */
export default async function CardsPage({ searchParams }: { searchParams: { login?: string } }) {
  const me = await viewer().catch(() => null)
  const login = searchParams.login?.trim() || me?.login || ''
  return (
    <>
      <Header />
      <main className="container mx-auto max-w-5xl space-y-6 px-4 py-10">
        <div>
          <h1 className="text-3xl font-bold">Share cards</h1>
          <p className="text-muted-foreground">Live stats cards for a GitHub README or a website. They refresh every hour.</p>
        </div>
        <CardBuilder initialLogin={login} />
      </main>
    </>
  )
}
