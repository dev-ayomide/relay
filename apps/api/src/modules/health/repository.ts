import { pool } from "@/db/client";

export class HealthRepository {
  ping = async () => {
    await pool().query("select 1");
  };
}
