// Generated public feedback types from R2cast.
export type TaskNotice = {
  tone: "success" | "info" | "warning";
  message: string;
};

export type TaskFollowUp = {
  run: () => Promise<void>;
  failure: string;
};

type TaskOutcome = TaskNotice & { followUp?: ReadonlyArray<TaskFollowUp> };

type ActionState = {
  scope: string;
  feedback: TaskFeedback;
  recovery?: TaskOutcome;
};

export type TaskFeedback =
  | ({ kind: "notice" } & TaskNotice)
  | { kind: "pending"; message: string }
  | { kind: "error" | "conflict"; message: string };
