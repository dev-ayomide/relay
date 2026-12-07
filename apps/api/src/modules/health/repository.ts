import { db } from "@/db/client";

export class HealthRepository {
  ping = async () => {
    await db().query("select 1");
  };
}
