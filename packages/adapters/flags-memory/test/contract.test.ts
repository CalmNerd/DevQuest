import { flagsContract } from "@devquest/ports/testing"
import { MemoryFlags } from "../src/index"

flagsContract("memory", async () => new MemoryFlags())
