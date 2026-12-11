import { postService } from "@/modules/posts/service";
import { jobRunner } from "./runner";

/** Registers every kind of background job, then starts the runner. Called once at boot. */
export function startJobs(runner = jobRunner) {
  runner.register("publish", { run: postService.run, failed: postService.failed });
  runner.start();
  return runner;
}
