const emptyPage = () => ({
  kind: "home",
  slug: null,
  snapshot: null,
  distribution: null,
  episodes: [],
});

export const initialNavigation = { page: emptyPage(), request: { phase: "idle" }, revision: 0 };

export function transitionNavigation(state, event) {
  switch (event.type) {
    case "home":
    case "signed-out":
      return { page: emptyPage(), request: { phase: "idle" }, revision: state.revision + 1 };
    case "show-requested":
    case "distribution-requested":
      return {
        ...state,
        revision: state.revision + 1,
        request: {
          phase: "loading",
          attempt: state.revision + 1,
          kind: event.type,
          slug: event.slug,
          more: event.more ?? false,
        },
      };
    case "show-loaded":
    case "distribution-loaded":
      if (state.request.phase !== "loading" || state.request.attempt !== event.attempt) {
        return state;
      }

      return loadedNavigation(state, event);
    case "snapshot-saved":
      return state.page.slug === event.slug
        ? { ...state, page: { ...state.page, snapshot: event.snapshot } }
        : state;
    case "episode-added":
      return state.page.slug === event.slug
        ? { ...state, page: { ...state.page, episodes: [...state.page.episodes, event.episode] } }
        : state;
    case "load-failed":
      return state.request.phase === "loading" && state.request.attempt === event.attempt
        ? { ...state, request: { phase: "failed" } }
        : state;
  }

  throw new Error(`Unknown navigation event ${event.type}.`);
}

function loadedNavigation(state, event) {
  const request = state.request;

  if (event.type === "show-loaded" && request.kind === "show-requested") {
    return {
      ...state,
      request: { phase: "idle" },
      page: {
        kind: "episodes",
        slug: request.slug,
        snapshot: event.data,
        distribution: null,
        episodes:
          request.more && state.page.slug === request.slug
            ? [...state.page.episodes, ...event.data.episodes]
            : event.data.episodes,
      },
    };
  }

  if (
    event.type === "distribution-loaded" &&
    request.kind === "distribution-requested" &&
    state.page.slug === request.slug
  ) {
    return {
      ...state,
      request: { phase: "idle" },
      page: { ...state.page, kind: "distribution", distribution: event.data },
    };
  }

  throw new Error("Navigation response does not match the requested view.");
}

export function transitionMutation(state, event) {
  if (event.type === "start" && state.phase !== "working") {
    return { phase: "working" };
  }

  if (state.phase === "working" && ["succeeded", "failed"].includes(event.type)) {
    return { phase: event.type };
  }

  throw new Error(`Cannot ${event.type} a studio action in ${state.phase}.`);
}

export function transitionTransfer(state, event) {
  if (event.type === "complete" && state.phase === "uploading") {
    return { phase: "completing" };
  }

  if (event.type === "confirmed" && state.phase === "completing") {
    return { phase: "ready" };
  }

  if (event.type === "failed" && ["uploading", "completing"].includes(state.phase)) {
    return { phase: "failed", interrupted: state.phase };
  }

  throw new Error(`Cannot ${event.type} a transfer in ${state.phase}.`);
}

export function transitionAuthentication(state, event) {
  if (event.type === "received" && state.phase === "loading") {
    return { phase: event.session.user ? "authenticated" : "signed-out", session: event.session };
  }

  if (event.type === "expired") {
    return { phase: "signed-out", session: { ...state.session, user: null } };
  }

  throw new Error(`Cannot ${event.type} authentication in ${state.phase}.`);
}

export function transitionMetadata(state, event) {
  if (event.type === "started") {
    return { phase: "loading", attempt: state.attempt + 1 };
  }

  if (event.type === "cancelled") {
    return { phase: "cancelled", attempt: state.attempt + 1 };
  }

  if (state.phase !== "loading" || state.attempt !== event.attempt) {
    return state;
  }

  if (["loaded", "failed", "timed-out"].includes(event.type)) {
    return { phase: event.type, attempt: state.attempt };
  }

  throw new Error(`Unknown metadata event ${event.type}.`);
}
