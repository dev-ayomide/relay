import { jobRunner } from "./runner";

/** Registers every kind of background job, then starts the runner. Called once at boot. */
export function startJobs(runner = jobRunner) {
  runner.start();
  return runner;
}
