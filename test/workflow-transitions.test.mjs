import assert from "node:assert/strict";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";

const { transitionInstallation } = await tsImport(
  "../packages/installer/src/install.ts",
  import.meta.url,
);

const { transitionHealth } = await tsImport("../packages/installer/src/health.ts", import.meta.url);

await test("planning cannot report an applied installation and apply requires owner health verification", () => {
  const planned = transitionInstallation({ status: "planning" }, { type: "exited", code: 0 });
  assert.equal(planned.status, "planned");
  assert.throws(() => transitionInstallation(planned, { type: "healthy" }));
  assert.throws(() => transitionInstallation({ status: "applying" }, { type: "healthy" }));
  const checking = transitionInstallation({ status: "applying" }, { type: "exited", code: 0 });
  assert.equal(checking.status, "checking");
  assert.equal(transitionInstallation(checking, { type: "healthy" }).status, "ready");
  const failed = transitionInstallation({ status: "applying" }, { type: "exited", code: 1 });
  assert.throws(() => transitionInstallation(failed, { type: "healthy" }));
});

await test("deployment retries cannot skip discovery or turn an unprotected owner route into ready", () => {
  const discovery = { phase: "discovery", attempt: 1 };
  assert.throws(() => transitionHealth(discovery, { type: "protected" }, 2));
  const owner = transitionHealth(discovery, { type: "discovered" }, 2);
  const waiting = transitionHealth(owner, { type: "unavailable", detail: "unreachable" }, 2);
  const retry = transitionHealth(waiting, { type: "retry" }, 2);
  assert.deepEqual(retry, { phase: "discovery", attempt: 2 });
  assert.equal(transitionHealth(retry, { type: "unavailable", detail: "DNS" }, 2).phase, "failed");
  const failure = transitionHealth(owner, { type: "unprotected" }, 2);
  assert.throws(() => transitionHealth(failure, { type: "protected" }, 2));
});
