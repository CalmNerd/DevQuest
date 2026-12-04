import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="container mx-auto max-w-xl px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">No such GitHub user</h1>
      <p className="mt-2 text-muted-foreground">Check the username. Organizations and bots don&apos;t have DevQuest profiles.</p>
      <Link className="mt-6 inline-block underline" href="/">
        Search again
      </Link>
    </main>
  )
}
