/** Saved `started`/`steps` arrays remain the installation journal on disk. */
export function installationStep(progress, name) {
  if (progress.steps.includes(name)) {
    return { status: "complete", name };
  }

  return { status: progress.started.includes(name) ? "interrupted" : "pending", name };
}

export function transitionStep(state, event) {
  if (event.type === "start" && ["pending", "interrupted"].includes(state.status)) {
    return { ...state, status: "running" };
  }

  if (state.status === "running") {
    if (event.type === "succeeded") {
      return { ...state, status: "complete" };
    }

    if (event.type === "failed") {
      return { ...state, status: "interrupted" };
    }
  }

  throw new Error(`Cannot ${event.type} an installation step in ${state.status}.`);
}

export function recordStep(progress, step) {
  if (["running", "interrupted", "complete"].includes(step.status)) {
    if (!progress.started.includes(step.name)) {
      progress.started.push(step.name);
    }
  }

  if (step.status === "complete" && !progress.steps.includes(step.name)) {
    progress.steps.push(step.name);
  }
}
