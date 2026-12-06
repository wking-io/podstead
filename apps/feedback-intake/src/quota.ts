import { DurableObject } from "cloudflare:workers";
import { dailyQuota, perInstallationQuota } from "./limits.ts";

const day = 86_400_000;

export class IntakeQuota extends DurableObject {
  private get sql() {
    return this.ctx.storage.sql;
  }
  private count(key: string) {
    return (
      this.sql.exec<{ n: number }>("SELECT n FROM counts WHERE key=?", key).toArray()[0]?.n ?? 0
    );
  }
  private bump(key: string) {
    this.sql.exec("INSERT INTO counts VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET n = n + 1", key);
  }
  async admit(installation: string, today: string) {
    this.sql.exec("CREATE TABLE IF NOT EXISTS counts (key TEXT PRIMARY KEY, n INTEGER NOT NULL)");

    if (
      this.count("total") >= dailyQuota ||
      this.count(`installation:${installation}`) >= perInstallationQuota
    ) {
      return false;
    }

    this.bump("total");
    this.bump(`installation:${installation}`);

    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.parse(`${today}T00:00:00.000Z`) + 2 * day);
    }

    return true;
  }
  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
