import Link from 'next/link'
import Header from '@/components/layout/Header'
import { GameRunner } from '@/components/games/GameRunner'

export const dynamic = 'force-dynamic'

export default function PlayPage({ params, searchParams }: { params: { game: string }; searchParams: { difficulty?: string } }) {
  const d = Number(searchParams.difficulty)
  const difficulty = d === 2 || d === 3 ? d : 1
  return (
    <>
      <Header />
      <main className="container mx-auto max-w-3xl space-y-4 px-4 py-10">
        <Link className="text-sm text-muted-foreground hover:underline" href="/games">
          ← Games
        </Link>
        <GameRunner mode="solo" game={params.game} difficulty={difficulty} />
      </main>
    </>
  )
}
