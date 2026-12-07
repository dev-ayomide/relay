import { explain } from "@/utils/attempt";
import type { Readiness } from "./dto";
import { HealthRepository } from "./repository";

export class HealthService {
  private repository = new HealthRepository();

  ready = async (): Promise<Readiness> => {
    const started = Date.now();
    await explain("The database isn't reachable.", this.repository.ping);
    return { status: "ready", databaseMs: Date.now() - started };
  };
}
