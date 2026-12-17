// Where the diagram looks. One rule: picking a place frames it; opening a component from far out
// brings it and its neighbours close enough to read, and closing it goes back to the view before;
// a selection, a hover, a list (what needs attention, probably not needed) or a refresh in the
// background never moves the diagram.
import { useCallback, useEffect, useRef, useState } from "react";
import { drawnFor, frameFor, litBy, type CanvasModel, type Flow, type FlowStep, type Index, type Place } from "../domain";
import type { Framing } from "../features/canvas/CanvasView";

/** The zoom a flow or an app is never framed further out than: names, grown to read, still fit, and a whole flow does. */
const PLACE_LEAST = 0.4;
/** The whole account opens close enough that names read (about 13 px), from the internet down: the rest is a scroll away. */
const ACCOUNT_LEAST = 0.6;
/** How far out a place is framed at most. */
export const leastFor = (place: Place) => (place.kind === "flow" || place.kind === "app" ? PLACE_LEAST : place.kind === "overview" ? ACCOUNT_LEAST : undefined);

interface Looking {
  model: CanvasModel;
  ix: Index;
  place: Place;
  steps: FlowStep[];
  flow: Flow | undefined;
  selected: string | null;
  attention: boolean;
  env: string | null;
}

export interface Camera {
  framing: Framing;
  /** Frame the place again: a place picked (even the one on screen), the frame button, a new snapshot. */
  reframe: () => void;
  /** Frame what Find found, with what it talks to. */
  find: (id: string) => void;
  /** Bring a component opened from far out close enough to read. */
  read: (id: string) => void;
  /** Frame these components (what breaks if one fails), remembering the view to go back to. */
  show: (ids: string[]) => void;
  /** A place is about to open from a list: keep the view, so going back to the list finds it. */
  leaveList: () => void;
  /** Going back to the list a place was opened from: its view comes back instead of a new framing. */
  backToList: () => void;
}

export function useCamera({ model, ix, place, steps, flow, selected, attention, env }: Looking): Camera {
  const [framing, setFraming] = useState<Framing>({ ids: null, key: 0 });
  const [picks, setPicks] = useState(0);
  const [found, setFound] = useState<string | null>(null);
  const [readable, setReadable] = useState<string | null>(null);
  const placeKey = JSON.stringify(place);
  // Framing waits while a component it needs is still folded into a group: the group opens first.
  const folded = useCallback((ids: string[]) => ids.some((id) => !!model.drawnAs.get(id)?.startsWith("group:")), [model]);

  // The place: when it is picked, or the environment changes. Not when Find picked something at the
  // same time: Find frames what it found instead.
  const [frameAsk, setFrameAsk] = useState(0);
  useEffect(() => {
    if (!found) setFrameAsk((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, env, picks]);
  const framedAsk = useRef(0);
  // How the next place framing relates to a list: leaving it keeps the view, going back restores it.
  const listMove = useRef<"leave" | "back" | null>(null);
  useEffect(() => {
    if (!frameAsk || framedAsk.current === frameAsk || folded(flow?.nodes ?? [])) return;
    framedAsk.current = frameAsk;
    const move = listMove.current;
    listMove.current = null;
    if (move === "back") return setFraming((f) => ({ ids: null, key: f.key + 1, restore: true }));
    // Probably not needed is a list: the diagram stays where it is, and what of it is drawn lights up.
    // Opened from What needs attention, the view is kept, so going back finds it as it was.
    if (place.kind === "cleanup") {
      if (move === "leave") setFraming((f) => ({ ids: null, key: f.key + 1, keepView: true, stay: true }));
      return;
    }
    const ids = frameFor(model, ix, place, steps);
    // A place is framed close enough to read its names; what doesn't fit starts from its entry.
    setFraming((f) => ({ ids: ids && ids.length ? ids : null, key: f.key + 1, least: leastFor(place), keepView: move === "leave" }));
  }, [frameAsk, folded, flow, model, ix, place, steps]);

  // Find: what it found, with what it talks to.
  useEffect(() => {
    if (!found || folded([found])) return;
    const l = litBy(model, ix, { node: found });
    const ids = l && l.tiles.size ? [...l.tiles] : drawnFor(model, ix, found);
    // What isn't drawn here moves nothing: its panel says so.
    if (ids.length) setFraming((f) => ({ ids, key: f.key + 1, remember: true, focus: drawnFor(model, ix, found)[0] ?? found }));
    setFound(null);
  }, [found, folded, model, ix]);

  // A component opened from far out (or off screen): it and its neighbours.
  useEffect(() => {
    if (!readable || folded([readable])) return;
    const l = litBy(model, ix, { node: readable });
    const at = drawnFor(model, ix, readable)[0];
    if (l && l.tiles.size && at) setFraming((f) => ({ ids: [...l.tiles], key: f.key + 1, onlyIfBelow: 0.8, remember: true, focus: at }));
    setReadable(null);
  }, [readable, folded, model, ix]);

  // Closing it goes back to the view before, unless the person moved the diagram. Not when a new
  // place or environment frames itself, or when a list opens over it.
  const around = `${placeKey}|${env}`;
  const was = useRef({ selected, around, attention });
  useEffect(() => {
    const prev = was.current;
    if (prev.selected && !selected && prev.around === around && !(attention && !prev.attention)) {
      setFraming((f) => ({ ids: null, key: f.key + 1, back: true }));
    }
    was.current = { selected, around, attention };
  }, [selected, around, attention]);

  // What needs attention opened over the account slides it beside the list, at the zoom on screen,
  // so what an item lights isn't under the panel; closing the list brings back the view before.
  const listWas = useRef({ attention, placeKey });
  useEffect(() => {
    const was = listWas.current;
    listWas.current = { attention, placeKey };
    if (was.attention === attention || was.placeKey !== placeKey || selected || place.kind !== "overview") return;
    if (attention) setFraming((f) => ({ ids: frameFor(model, ix, place, steps), key: f.key + 1, slide: true, keepView: true }));
    // Opened from a link, the list kept no view: the account is framed as it opens.
    else setFraming((f) => ({ ids: frameFor(model, ix, place, steps), key: f.key + 1, restore: true, orFrame: true, least: leastFor(place) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attention, placeKey]);

  const reframe = useCallback(() => setPicks((n) => n + 1), []);
  const show = useCallback((ids: string[]) => setFraming((f) => ({ ids, key: f.key + 1, remember: true })), []);
  const leaveList = useCallback(() => (listMove.current = "leave"), []);
  const backToList = useCallback(() => (listMove.current = "back"), []);
  return { framing, reframe, find: setFound, read: setReadable, show, leaveList, backToList };
}
