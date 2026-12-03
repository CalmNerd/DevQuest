import { eq } from "drizzle-orm"
import { githubAccounts, users, type Database } from "@devquest/db"
import type { TokenStore } from "@devquest/github"

export function dbTokenStore(db: Database): TokenStore {
  return {
    async load(userId) {
      const [row] = await db.select().from(githubAccounts).where(eq(githubAccounts.userId, userId)).limit(1)
      return row ?? null
    },
    async save(userId, enc) {
      const [user] = await db.select({ githubId: users.githubId }).from(users).where(eq(users.id, userId)).limit(1)
      if (!user) throw new Error(`No user ${userId}`)
      await db
        .insert(githubAccounts)
        .values({ userId, githubId: user.githubId, ...enc, status: "active" })
        .onConflictDoUpdate({ target: githubAccounts.userId, set: { ...enc, status: "active", updatedAt: new Date() } })
    },
    async markNeedsReauth(userId) {
      await db.update(githubAccounts).set({ status: "needs_reauth", updatedAt: new Date() }).where(eq(githubAccounts.userId, userId))
    },
  }
}
