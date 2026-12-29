// The side panels left on the way to the one shown, each as it was: where it was scrolled, what was
// unfolded and the control used, so coming back to one lands where it was left.

export interface LeftPanel {
  key: string;
  top: number;
  /** Which of its folds were open, in order. */
  open: number[];
  /** The control used last, by its place among them and its words. */
  control: { at: number; said: string } | null;
}

/**
 * Another panel is shown (`key`; none with `null`) in place of the one `left`: the trail then, and how it was
 * left when this goes back to it. Opened again rather than gone back to, a panel starts afresh.
 */
export function onPanel(trail: LeftPanel[], left: LeftPanel | null, key: string | null, wentBack: boolean): { trail: LeftPanel[]; back: LeftPanel | null } {
  if (key === null) return { trail: [], back: null };
  const at = trail.findIndex((l) => l.key === key);
  if (wentBack && at >= 0) return { trail: trail.slice(0, at), back: trail[at] };
  const others = trail.filter((l) => l.key !== key && l.key !== left?.key);
  return { trail: left ? [...others, left] : others, back: null };
}

const CONTROLS = "button, a, summary";

/** How a panel is now, with the control in it that `target` is part of. */
export function panelNow(key: string, panel: HTMLElement, target: EventTarget | null): LeftPanel {
  const controls = [...panel.querySelectorAll<HTMLElement>(CONTROLS)];
  const used = target instanceof Element ? target.closest<HTMLElement>(CONTROLS) : null;
  const at = used ? controls.indexOf(used) : -1;
  return {
    key,
    top: panel.scrollTop,
    open: [...panel.querySelectorAll("details")].flatMap((d, i) => (d.open ? [i] : [])),
    control: at < 0 ? null : { at, said: controls[at].textContent ?? "" },
  };
}

/** Puts a panel back as it was left. Answers whether the control used last took the focus. */
export function putBack(panel: HTMLElement, left: LeftPanel): boolean {
  panel.querySelectorAll("details").forEach((d, i) => (d.open = left.open.includes(i)));
  panel.scrollTop = left.top;
  if (!left.control) return false;
  const { at, said } = left.control;
  const controls = [...panel.querySelectorAll<HTMLElement>(CONTROLS)];
  const control = controls[at]?.textContent === said ? controls[at] : controls.find((c) => c.textContent === said);
  control?.focus({ preventScroll: true });
  return !!control;
}
