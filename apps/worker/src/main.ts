/**
 * The worker deployable. It shares the API's codebase and composition root (one image,
 * two commands) and scales separately: job consumers, schedules and, from phase 4, game rooms.
 */
import { runWorker } from "@devquest/api/worker"

void runWorker()
