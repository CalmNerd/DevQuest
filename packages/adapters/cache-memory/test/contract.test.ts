import { cacheContract } from "@devquest/ports/testing"
import { MemoryCache } from "../src/index"

cacheContract("memory", async () => new MemoryCache())
