import { useCallback, useEffect, useRef, useState } from "react";
import { fromHash, popped, pushed, startAt, toHash, viewBackTo, waysAt, waysIn, type Step, type Steps, type Way, type Whereabouts } from "../domain";

/** How a step is reached: opening something, going back (closing it, or a way back), or changing the one on screen. */
type How = "open" | "back" | "replace";

interface Shown extends Step {
  steps: Steps;
  /** The last move was Back or Forward (the browser's or the toolbar's), not a click here. */
  popped: boolean;
  /** The last move went back, rather than opening something. */
  back: boolean;
  /** The view of the diagram to go back to, by name, when the last move went back to where something was opened or an environment left. */
  returned: { view: string } | null;
}

const isStep = (a: Step, b: Step) => toHash(a.here) === toHash(b.here) && JSON.stringify(a.ways) === JSON.stringify(b.ways);

/**
 * Where the person is, kept in the browser's history: every place and selection is a step, with the
 * ways back from it, so Back, Forward and the URL work in the desktop app and in the web demo alike.
 * The environment shown is part of it; whereabouts that name none keep the one on screen.
 *
 * `keep` fits whereabouts to the snapshot on screen (Back and links can name another's).
 * `firstEnv` is the environment to open in when the URL names none.
 * `historyKeys`: the UI handles ⌘[ and ⌘] itself, where no browser does it.
 */
export function useWhereabouts(keep: (w: Whereabouts) => Whereabouts, firstEnv: string | null, historyKeys: boolean) {
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const inEnv = (w: Whereabouts, env: string | null | undefined): Whereabouts => {
    const kept = keepRef.current(w);
    return kept.env === undefined ? { ...kept, env } : kept;
  };
  const [state, setState] = useState<Shown>(() => {
    const here = inEnv(fromHash(window.location.hash), firstEnv);
    return { here, ways: waysAt(waysIn(window.history.state), here), steps: startAt(window.history.state), popped: false, back: false, returned: null };
  });
  // Read by callbacks that outlive a render (a scan finishing, a tray click).
  const latest = useRef(state);
  latest.current = state;
  // What each step of history holds, as far as this page has seen it: going back to the step before
  // (Escape or × closing what was just opened) is Back, not a new step that Back would undo.
  const trail = useRef<Step[]>([]);
  trail.current[state.steps.at] ??= state;

  const show = useCallback((next: Whereabouts, how: How, given?: Way[], leftAs?: string) => {
    const { here: from, ways: held, steps } = latest.current;
    const here = inEnv(next, from.env);
    const to: Step = { here, ways: given ?? waysAt(held, here) };
    if (how === "back" && steps.at > 0 && trail.current[steps.at - 1] && isStep(trail.current[steps.at - 1], to)) return window.history.back();
    // Opening what is on screen is no step; what it was opened from can still change.
    const same = how === "replace" || toHash(here) === toHash(from);
    const after = same ? steps : pushed(steps);
    trail.current = [...trail.current.slice(0, after.at), to];
    window.history[same ? "replaceState" : "pushState"]({ at: after.at, ways: to.ways }, "", toHash(here));
    const view = leftAs ?? (how === "back" ? viewBackTo(held, to) : null);
    latest.current = { ...to, steps: after, popped: false, back: how === "back", returned: view === null ? null : { view } };
    setState(latest.current);
  }, []);
  /** Opens something. The ways back that still hold there are kept, unless `ways` says which. */
  const go = useCallback((next: Whereabouts, ways?: Way[]) => show(next, "open", ways), [show]);
  /** Goes back somewhere: closes a panel, or takes a way back. */
  const goBack = useCallback((next: Whereabouts, ways?: Way[]) => show(next, "back", ways), [show]);
  /** Changes the step on screen; `leftAs` names the view kept when it was left, to come back to it. */
  const replace = useCallback((next: Whereabouts, ways?: Way[], leftAs?: string) => show(next, "replace", ways, leftAs), [show]);
  const back = useCallback(() => latest.current.steps.at > 0 && window.history.back(), []);
  const forward = useCallback(() => latest.current.steps.at < latest.current.steps.last && window.history.forward(), []);

  useEffect(() => {
    const { here, ways, steps } = latest.current;
    window.history.replaceState({ at: steps.at, ways }, "", toHash(here));
    const onPop = (e: PopStateEvent) => {
      const was = latest.current;
      const steps = popped(was.steps, e.state);
      const here = inEnv(fromHash(window.location.hash), was.here.env);
      const to: Step = { here, ways: waysAt(waysIn(e.state), here) };
      if (e.state === null) window.history.replaceState({ at: steps.at, ways: to.ways }, "", toHash(here));
      trail.current[steps.at] = to;
      const isBack = steps.at < was.steps.at;
      const view = isBack ? viewBackTo(was.ways, to) : null;
      latest.current = { ...to, steps, popped: true, back: isBack, returned: view === null ? null : { view } };
      setState(latest.current);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!historyKeys) return;
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || typing(e.target) || (e.key !== "[" && e.key !== "]")) return;
      e.preventDefault();
      if (e.key === "[") back();
      else forward();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [historyKeys, back, forward]);

  const { here, ways, steps } = state;
  return { here, ways, popped: state.popped, wentBack: state.back, returned: state.returned, go, goBack, replace, back, forward, canBack: steps.at > 0, canForward: steps.at < steps.last };
}
