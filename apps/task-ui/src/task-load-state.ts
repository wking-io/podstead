import type { Asset, Show } from "../../../packages/contracts/src/index";
import type { DistributionReport, Destination } from "../../../packages/ui/src/distribution";

type Loading = { kind: "loading"; request: number };

type Failed = { kind: "failed"; request: number; message: string };

type Inactive = { kind: "inactive"; request: number };

export type ContentLoadState =
  | Loading
  | Failed
  | Inactive
  | { kind: "missing"; request: number; permissions: Array<string> }
  | { kind: "ready"; request: number; show: Show; permissions: Array<string> };

export type ContentLoadEvent =
  | { type: "load"; request: number }
  | { type: "cancel"; request: number }
  | { type: "failed"; request: number; message: string }
  | { type: "missing"; request: number; permissions: Array<string> }
  | { type: "loaded"; request: number; show: Show; permissions: Array<string> }
  | { type: "created"; request: number; show: Show }
  | { type: "permissions-refreshed"; request: number; permissions: Array<string> }
  | { type: "edited"; request: number; show: Show }
  | { type: "cover-attached"; request: number; asset: Asset }
  | { type: "saved"; request: number; previous: Show; show: Show };

export function contentLoadTransition(
  state: ContentLoadState,
  event: ContentLoadEvent,
): ContentLoadState {
  if (event.type === "load") {
    return event.request > state.request ? { kind: "loading", request: event.request } : state;
  }

  if (event.request !== state.request) {
    return state;
  }

  switch (event.type) {
    case "cancel":
      return { kind: "inactive", request: event.request };
    case "failed":
    case "missing":
    case "loaded":
      return completeContentLoad(state, event);
    case "created":
      return state.kind === "missing" ? { ...state, kind: "ready", show: event.show } : state;
    case "permissions-refreshed":
      return state.kind === "ready" ? { ...state, permissions: event.permissions } : state;
    case "cover-attached":
      return state.kind === "ready"
        ? { ...state, show: { ...state.show, cover: event.asset } }
        : state;
    case "edited":
      return state.kind === "ready" ? { ...state, show: event.show } : state;
    case "saved":
      return state.kind === "ready"
        ? {
            ...state,
            show:
              state.show === event.previous
                ? event.show
                : { ...state.show, revision: event.show.revision },
          }
        : state;
  }
}

function completeContentLoad(
  state: ContentLoadState,
  event: Extract<ContentLoadEvent, { type: "failed" | "missing" | "loaded" }>,
): ContentLoadState {
  if (state.kind !== "loading" || state.request !== event.request) {
    return state;
  }

  switch (event.type) {
    case "failed":
      return { kind: "failed", request: event.request, message: event.message };
    case "missing":
      return { kind: "missing", request: event.request, permissions: event.permissions };
    case "loaded":
      return {
        kind: "ready",
        request: event.request,
        permissions: event.permissions,
        show: event.show,
      };
  }
}

export type DistributionLoadState =
  | Loading
  | Failed
  | Inactive
  | { kind: "ready"; request: number; report: DistributionReport; canSave: boolean };

export type DistributionLoadEvent =
  | { type: "load"; request: number }
  | { type: "cancel"; request: number }
  | { type: "failed"; request: number; message: string }
  | { type: "loaded"; request: number; report: DistributionReport; canSave: boolean }
  | { type: "checks-refreshed"; request: number; report: DistributionReport }
  | { type: "record-saved"; request: number; id: Destination["id"]; record: Destination["record"] };

export function distributionLoadTransition(
  state: DistributionLoadState,
  event: DistributionLoadEvent,
): DistributionLoadState {
  if (event.type === "load") {
    return event.request > state.request ? { kind: "loading", request: event.request } : state;
  }

  if (event.request !== state.request) {
    return state;
  }

  switch (event.type) {
    case "cancel":
      return { kind: "inactive", request: event.request };
    case "failed":
      return state.kind === "loading"
        ? { kind: "failed", request: event.request, message: event.message }
        : state;
    case "loaded":
      return state.kind === "loading"
        ? { kind: "ready", request: event.request, report: event.report, canSave: event.canSave }
        : state;
    case "record-saved":
      return state.kind === "ready"
        ? {
            ...state,
            report: {
              ...state.report,
              providers: state.report.providers.map((provider) =>
                provider.id === event.id ? { ...provider, record: event.record } : provider,
              ),
            },
          }
        : state;
    case "checks-refreshed":
      return state.kind === "ready"
        ? {
            ...state,
            report: {
              ...event.report,
              providers: event.report.providers.map((provider) => ({
                ...provider,
                record:
                  state.report.providers.find((old) => old.id === provider.id)?.record ??
                  provider.record,
              })),
            },
          }
        : state;
  }
}

export function contentPermissions(state: ContentLoadState) {
  return state.kind === "ready" || state.kind === "missing" ? state.permissions : [];
}
