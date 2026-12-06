import { receiveFeedback } from "./intake.ts";
import type { IntakeQuota } from "./quota.ts";

export { IntakeQuota } from "./quota.ts";

type IntakeEnv = {
  REPORTS: R2Bucket;
  SOURCE_LIMIT: RateLimit;
  INSTALLATION_LIMIT: RateLimit;
  QUOTA: DurableObjectNamespace<IntakeQuota>;
};

export default {
  fetch: (request: Request, env: IntakeEnv) =>
    receiveFeedback(request, env.REPORTS, {
      source: env.SOURCE_LIMIT,
      installation: env.INSTALLATION_LIMIT,
      admit: (installation, day) => env.QUOTA.getByName(day).admit(installation, day),
    }),
};
