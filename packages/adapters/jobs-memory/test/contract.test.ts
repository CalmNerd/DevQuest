import { jobQueueContract } from "@devquest/ports/testing"
import { MemoryJobQueue } from "../src/index"

jobQueueContract("memory", async () => new MemoryJobQueue({ log: { info() {}, warn() {}, error() {} } }))
