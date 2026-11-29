export function transitionUpload(state, event) {
  switch (event.type) {
    case "start":
      if (state.phase === "idle") {
        return { phase: "opening" };
      }

      break;
    case "prepared":
      if (state.phase === "opening") {
        return { phase: "transferring", session: event.session };
      }

      break;
    case "parts-sent":
      if (state.phase === "transferring") {
        return { phase: "completing", session: state.session, parts: event.parts };
      }

      break;
    case "uploaded":
      if (state.phase === "completing") {
        return { ...state, phase: "submitting" };
      }

      break;
    case "submitted":
      if (state.phase === "submitting") {
        return { phase: "complete" };
      }

      break;
    case "failed":
      if (["opening", "transferring", "completing", "submitting"].includes(state.phase)) {
        return { ...state, phase: "failed", interrupted: state.phase };
      }

      break;
    case "reset":
      if (["failed", "complete"].includes(state.phase)) {
        return { phase: "idle" };
      }

      break;
  }

  throw new Error(`Cannot ${event.type} an upload in ${state.phase}.`);
}

export function abortableUpload(state) {
  return state.phase === "failed" && state.interrupted === "transferring";
}
