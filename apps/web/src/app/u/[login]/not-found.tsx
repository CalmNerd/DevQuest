import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="container mx-auto max-w-xl px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">Not on DevQuest yet</h1>
      <p className="mt-2 text-muted-foreground">This developer hasn&apos;t signed in to DevQuest, so there are no synced stats to show.</p>
      <Link className="mt-6 inline-block underline" href="/onboarding">
        Join DevQuest
      </Link>
    </main>
  )
}
