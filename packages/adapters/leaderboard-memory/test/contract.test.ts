import { leaderboardContract } from "@devquest/ports/testing"
import { MemoryLeaderboard } from "../src/index"

leaderboardContract("memory", async () => new MemoryLeaderboard())
