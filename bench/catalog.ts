import { publicationSuites } from "./suites/publication";
import { transferSuites } from "./suites/transfers";
import { uiSuites } from "./suites/ui";
import { authorizationSuites } from "./suites/authorization";
import { installationSuites } from "./suites/installation";

export const suites = [
  ...publicationSuites,
  ...transferSuites,
  ...uiSuites,
  ...authorizationSuites,
  ...installationSuites,
];
