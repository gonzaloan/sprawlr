// Where the diagram looks. One rule: picking a place frames it; opening a component from far out
// brings it and its neighbours close enough to read, and closing it goes back to the view before;
// a selection, a hover, a list (what needs attention, probably not needed) or a refresh in the
// background never moves the diagram. Resting on a step of a flow that is out of view slides it in.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { drawnFor, frameFor, inTheCloud, litBy, type CanvasModel, type FlowStep, type Index, type Place } from "../domain";
import { cloudOfApps } from "../features/canvas/arrange";
import { MAP_LEAST, type Framing } from "../features/canvas/Framer";

/** The zoom a flow or an app is never framed further out than: names, grown to read, still fit, and a whole flow does. */
const PLACE_LEAST = 0.4;
/**
 * The whole account opens close enough that names read (about 13 px). When it doesn't fit there, one
 * drawn by app opens whole, as a map of them; another, from the internet down, the rest a scroll away.
 */
const ACCOUNT_LEAST = 0.6;

/** How far out a place is framed at most, and what of it when that isn't enough. */
export function limitsFor(m: CanvasModel, place: Place, ids: string[] | null): Pick<Framing, "least" | "map" | "core"> {
  if (place.kind === "overview") return { least: ACCOUNT_LEAST, ...(cloudOfApps(m) ? { map: MAP_LEAST } : {}) };
  if (place.kind !== "flow" && place.kind !== "app") return {};
  const core = inTheCloud(m, ids ?? []);
  return { least: PLACE_LEAST, ...(core.length ? { core } : {}) };
}

interface Looking {
  model: CanvasModel;
  ix: Index;
  place: Place;
  steps: FlowStep[];
  /** The component, or the group of them, whose panel is open. */
  selected: string | null;
  attention: boolean;
  env: string | null;
  /** The view to go back to, when the last move went back to where something was opened from. */
  returned: { view: string } | null;
}

export interface Camera {
  framing: Framing;
  /** Frame the place again: a place picked (even the one on screen), a new snapshot. */
  reframe: () => void;
  /** Show all of the place, however small: the frame button. */
  whole: () => void;
  /** Frame what Find found, with what it talks to. */
  find: (id: string) => void;
  /** Bring a component opened from far out close enough to read. */
  read: (id: string) => void;
  /** Frame these components (what breaks if one fails), remembering the view to go back to. */
  show: (ids: string[]) => void;
  /** Keep the view on screen under this name, to go back to it. */
  keep: (view: string) => void;
  /** For the diagram, which knows its view. */
  keeper: MutableRefObject<(view: string) => void>;
}

export function useCamera({ model, ix, place, steps, selected, attention, env, returned }: Looking): Camera {
  const [framing, setFraming] = useState<Framing>({ ids: null, key: 0 });
  const [picks, setPicks] = useState(0);
  const [found, setFound] = useState<string | null>(null);
  const [readable, setReadable] = useState<string | null>(null);
  const placeKey = JSON.stringify(place);

  // The place: when it is picked, or the environment changes. Not when Find picked something at the
  // same time: Find frames what it found instead.
  const [frameAsk, setFrameAsk] = useState(0);
  useEffect(() => {
    if (!found) setFrameAsk((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, env, picks]);
  // Going back to where something was opened from: as it was left there, even when the place is the same.
  useEffect(() => {
    if (returned) setFrameAsk((n) => n + 1);
  }, [returned]);
  const framedAsk = useRef(0);
  const framedEnv = useRef<string | null | undefined>(undefined);
  const wentBackTo = useRef<Looking["returned"]>(null);
  useEffect(() => {
    if (!frameAsk || framedAsk.current === frameAsk) return;
    framedAsk.current = frameAsk;
    const restore = returned !== wentBackTo.current ? returned?.view : undefined;
    wentBackTo.current = returned;
    const before = framedEnv.current;
    framedEnv.current = env;
    // Probably not needed is a list: the diagram stays where it is, and what of it is drawn lights up.
    if (!restore && place.kind === "cleanup" && before === env) return;
    const ids = frameFor(model, ix, place, steps);
    // A place is framed close enough to read its names; what doesn't fit starts from its entry, but
    // the component it opens with (where errors start) is always in sight.
    const inSight = selected ? drawnFor(model, ix, selected)[0] : undefined;
    setFraming((f) => ({ ids: ids && ids.length ? ids : null, key: f.key + 1, ...limitsFor(model, place, ids), restore, inSight }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a selection of its own moves nothing here
  }, [frameAsk, model, ix, place, steps, env]);

  // Find: what it found, with what it talks to.
  useEffect(() => {
    if (!found) return;
    const l = litBy(model, ix, { node: found });
    const ids = l && l.tiles.size ? [...l.tiles] : drawnFor(model, ix, found);
    // What isn't drawn here moves nothing: its panel says so.
    if (ids.length) setFraming((f) => ({ ids, key: f.key + 1, remember: true, always: true, focus: drawnFor(model, ix, found)[0] ?? found }));
    // Its environment is the one the diagram was last framed in: going back to another frames that one.
    framedEnv.current = env;
    setFound(null);
  }, [found, model, ix, env]);

  // A component opened from far out (or off screen): it and its neighbours.
  useEffect(() => {
    if (!readable) return;
    const l = litBy(model, ix, { node: readable });
    const at = drawnFor(model, ix, readable)[0];
    if (l && l.tiles.size && at) setFraming((f) => ({ ids: [...l.tiles], key: f.key + 1, remember: true, focus: at }));
    setReadable(null);
  }, [readable, model, ix]);

  // Closing it goes back to the view before, unless the person moved the diagram. Not when a new
  // place or environment frames itself, when a list opens over it, or on the way back somewhere, which has its own view.
  const around = `${placeKey}|${env}`;
  const was = useRef({ selected, around, attention });
  useEffect(() => {
    const prev = was.current;
    if (prev.selected && !selected && prev.around === around && !(attention && !prev.attention) && !returned) {
      setFraming((f) => ({ ids: null, key: f.key + 1, back: true }));
    }
    was.current = { selected, around, attention };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, around, attention]);

  // What needs attention opened over the account slides it beside the list, further out only
  // if its width needs it, so what an item lights isn't under the panel; closing the list brings back the view before.
  const keeper = useRef<(view: string) => void>(() => {});
  const beforeList = useRef<string | undefined>(undefined);
  const listWas = useRef({ attention, placeKey });
  useEffect(() => {
    const was = listWas.current;
    listWas.current = { attention, placeKey };
    if (attention && !was.attention && !returned) beforeList.current = undefined;
    if (was.attention === attention || was.placeKey !== placeKey || selected || returned || place.kind !== "overview") return;
    const ids = frameFor(model, ix, place, steps);
    if (attention) {
      beforeList.current = `list ${Date.now()}`;
      keeper.current(beforeList.current);
      return setFraming((f) => ({ ids, key: f.key + 1, slide: true }));
    }
    // Opened from a link, the list kept no view: the account is framed as it opens.
    setFraming((f) => ({ ids, key: f.key + 1, restore: beforeList.current, unlessMoved: true, ...limitsFor(model, place, ids) }));
    beforeList.current = undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attention, placeKey]);

  const reframe = useCallback(() => setPicks((n) => n + 1), []);
  const whole = useCallback(() => setFraming((f) => ({ ids: frameFor(model, ix, place, steps), key: f.key + 1 })), [model, ix, place, steps]);
  const show = useCallback((ids: string[]) => setFraming((f) => ({ ids, key: f.key + 1, remember: true })), []);
  const keep = useCallback((view: string) => keeper.current(view), []);
  return { framing, reframe, whole, find: setFound, read: setReadable, show, keep, keeper };
}
