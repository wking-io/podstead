import { legacyUploadSuites } from "./suites/legacy-upload.mjs";
import { publicationSuites } from "./suites/publication";
import { transferSuites } from "./suites/transfers";
import { uiSuites } from "./suites/ui";
import { authorizationSuites } from "./suites/authorization";
import { installationSuites } from "./suites/installation";
import { studioSuites } from "./suites/studio.mjs";
import { artworkSuites } from "./suites/artwork";

export const suites = [
  ...publicationSuites,
  ...transferSuites,
  ...uiSuites,
  ...authorizationSuites,
  ...installationSuites,
  ...studioSuites,
  ...legacyUploadSuites,
  ...artworkSuites,
];
