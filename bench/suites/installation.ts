import { transitionInstallation } from "../../packages/installer/src/install";
import type { Installation } from "../../packages/installer/src/install";
import { transitionHealth } from "../../packages/installer/src/health";
import type { DeploymentHealth } from "../../packages/installer/src/health";
import { scenario as c, rejected } from "../harness";
import type { Cases, Suite } from "../harness";

export const installationSuites: Array<Suite> = [
  {
    name: "installation",
    states: {
      planning: [
        c(
          "plan-exit",
          "planned",
          () => transitionInstallation({ status: "planning" }, { type: "exited", code: 0 }).status,
        ),
      ],
      applying: [
        c(
          "apply-exit",
          "checking",
          () => transitionInstallation({ status: "applying" }, { type: "exited", code: 0 }).status,
        ),
      ],
      checking: [
        c(
          "health-failure",
          "failed",
          () =>
            transitionInstallation(
              { status: "checking" },
              { type: "failed", message: "Unavailable" },
            ).status,
        ),
      ],
      planned: [
        c("terminal", "rejected", () =>
          rejected(
            () => transitionInstallation({ status: "planned" }, { type: "healthy" }),
            /planned/,
          ),
        ),
      ],
      ready: [
        c(
          "healthy",
          "ready",
          () => transitionInstallation({ status: "checking" }, { type: "healthy" }).status,
        ),
      ],
      failed: [
        c(
          "process-error",
          "failed",
          () => transitionInstallation({ status: "applying" }, { type: "exited", code: 1 }).status,
        ),
      ],
    } satisfies Record<Installation["status"], Cases>,
  },
  {
    name: "deployment-health",
    states: {
      discovery: [
        c(
          "retry",
          "discovery",
          () =>
            transitionHealth({ phase: "waiting", attempt: 1, detail: "DNS" }, { type: "retry" }, 3)
              .phase,
        ),
      ],
      owner: [
        c(
          "discovered",
          "owner",
          () =>
            transitionHealth({ phase: "discovery", attempt: 1 }, { type: "discovered" }, 3).phase,
        ),
      ],
      waiting: [
        c(
          "unavailable",
          "waiting",
          () =>
            transitionHealth(
              { phase: "discovery", attempt: 1 },
              { type: "unavailable", detail: "DNS" },
              3,
            ).phase,
        ),
      ],
      ready: [
        c(
          "protected",
          "ready",
          () => transitionHealth({ phase: "owner", attempt: 1 }, { type: "protected" }, 3).phase,
        ),
      ],
      failed: [
        c(
          "unprotected",
          "failed",
          () => transitionHealth({ phase: "owner", attempt: 1 }, { type: "unprotected" }, 3).phase,
        ),
        c(
          "retry-exhausted",
          "failed",
          () =>
            transitionHealth(
              { phase: "discovery", attempt: 3 },
              { type: "unavailable", detail: "DNS" },
              3,
            ).phase,
        ),
      ],
    } satisfies Record<DeploymentHealth["phase"], Cases>,
  },
];
