import { logger } from "@/config/logger";
import { inboxService } from "@/modules/inbox/service";
import { postService } from "@/modules/posts/service";
import { wakeService } from "@/modules/wake/service";
import { optional } from "@/utils/attempt";
import { housekeeping } from "./housekeeping";
import { jobRunner } from "./runner";

/** Registers every kind of background job, then starts the runner. Called once at boot. */
export function startJobs(runner = jobRunner) {
  postService.afterPosting = wakeService.queueMeasures;
  runner.register("publish", { run: postService.run, failed: postService.failed });
  runner.register("measure", { run: wakeService.measure });
  runner.register("scan", { run: wakeService.scan });
  runner.register("follow_up", { run: wakeService.followUp });
  runner.register("housekeeping", { run: housekeeping.run });
  runner.register("suggest", { run: inboxService.suggest, failed: inboxService.failed, usesModel: true });
  runner.start();
  void optional("Queueing daily scans", async () => {
    const n = await wakeService.ensureScans();
    logger.info("Daily scans queued", { projects: n });
    await housekeeping.queueNext();
  });
  return runner;
}
