import { test } from "@playwright/test";

export { browserOrigin, freePort, reserveBrowserPort } from "./free-port";

export const browserTestTimeout = 60_000;

export function uniqueSlug(prefix: string): string {
  return `${prefix}-${Date.now()}-${test.info().workerIndex}`;
}
