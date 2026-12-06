import { receiveFeedback } from "./intake";

type IntakeEnv = { REPORTS: R2Bucket };

export default {
  fetch: (request: Request, env: IntakeEnv) => receiveFeedback(request, env.REPORTS),
};
