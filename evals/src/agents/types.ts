import type { Studio } from "../studio.ts";
import type { TraceEvent } from "../trace.ts";
import type { Workspace } from "../workspace.ts";

export type AgentContext = {
  readonly studio: Studio;
  readonly workspace: Workspace;
  readonly model?: string;
};

export type AgentSession = {
  readonly name: string;
  send(turn: number, text: string): Promise<Array<TraceEvent>>;
  close(): Promise<void>;
};
