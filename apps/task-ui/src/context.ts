import { Schema as S } from "effect";
import { Id, Slug } from "../../../packages/contracts/src/index";

export const TaskViewContext = S.Struct({
  slug: Slug,
  view: S.Literals([
    "show-setup",
    "episode-create",
    "episode-review",
    "release-publish",
    "release-schedule",
    "episode-correct",
    "distribution",
  ]),
  id: S.optionalKey(Id),
  releaseId: S.optionalKey(Id),
});

export type TaskViewContext = typeof TaskViewContext.Type;
