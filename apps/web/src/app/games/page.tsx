import Link from 'next/link'
import { ApiError } from '@devquest/api-client'
import { publicApi } from '@/lib/api/server'
import Header from '@/components/layout/Header'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { GameHistory } from '@/components/games/GameHistory'

export const dynamic = 'force-dynamic'

/** Games hub: quick solo games, the daily challenge, and ranked duels. */
export default async function GamesPage() {
  const api = publicApi({ revalidate: 30, tags: ['games'] })
  let games, daily
  try {
    ;[games, daily] = await Promise.all([api.call('games'), api.call('gameDaily', {})])
  } catch (error) {
    if (error instanceof ApiError && error.code === 'feature_disabled') {
      return (
        <>
          <Header />
          <p className="py-16 text-center text-muted-foreground">Games are not turned on yet.</p>
        </>
      )
    }
    throw error
  }

  return (
    <>
      <Header />
      <main className="container mx-auto max-w-5xl space-y-8 px-4 py-10">
        <div>
          <h1 className="text-3xl font-bold">Games</h1>
          <p className="text-muted-foreground">Short developer quizzes. Answers are checked on the server, every round has a timer, and results count toward your points.</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Daily challenge</CardTitle>
              <CardDescription>
                {daily.game.title}, {daily.rounds} rounds. The same questions for everyone today ({daily.day}, UTC), one try each.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button asChild>
                <Link href="/games/daily">Play today&apos;s challenge</Link>
              </Button>
              {daily.board.length > 0 ? (
                <ol className="space-y-1 text-sm">
                  {daily.board.slice(0, 5).map((e) => (
                    <li key={e.user.login} className="flex justify-between">
                      <span>
                        {e.rank}. <Link className="hover:underline" href={`/u/${encodeURIComponent(e.user.login)}`}>@{e.user.login}</Link>
                      </span>
                      <span className="tabular-nums">{e.score}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted-foreground">No one has finished today&apos;s challenge yet.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Ranked duels</CardTitle>
              <CardDescription>Play someone near your rating, live. Five rounds, same questions, Glicko-2 rating.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/games/duel">Find an opponent</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/leaderboards?metric=game_rating">Duel leaderboard</Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Practice</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {games.games.map((g) => (
              <Card key={g.code}>
                <CardHeader>
                  <CardTitle className="text-lg">{g.title}</CardTitle>
                  <CardDescription>{g.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex gap-2">
                  {[1, 2, 3].map((d) => (
                    <Button key={d} size="sm" variant={d === 1 ? 'default' : 'outline'} asChild>
                      <Link href={`/games/play/${g.code}?difficulty=${d}`}>{['Easy', 'Medium', 'Hard'][d - 1]}</Link>
                    </Button>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
        <GameHistory />
      </main>
    </>
  )
}
