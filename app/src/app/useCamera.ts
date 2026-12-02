// Where the diagram looks. One rule: picking a place frames it; opening a component from far out
// brings it and its neighbours close enough to read, and closing it goes back to the view before;
// a selection, a hover or a refresh in the background never moves the diagram.
import { useCallback, useEffect, useRef, useState } from "react";
import { drawnFor, frameFor, litBy, type CanvasModel, type Flow, type FlowStep, type Index, type Place } from "../domain";
import type { Framing } from "../features/canvas/CanvasView";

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
}

export function useCamera({ model, ix, place, steps, flow, selected, attention, env }: Looking): Camera {
  const [framing, setFraming] = useState<Framing>({ ids: null, key: 0 });
  const [picks, setPicks] = useState(0);
  const [found, setFound] = useState<string | null>(null);
  const [readable, setReadable] = useState<string | null>(null);
  const placeKey = JSON.stringify(place);
  // Framing waits while a component it needs is still folded into a group: the group opens first.
  const folded = useCallback((ids: string[]) => ids.some((id) => !!model.drawnAs.get(id)?.startsWith("group:")), [model]);

  // The place: when it is picked, or the environment changes.
  const [frameAsk, setFrameAsk] = useState(0);
  useEffect(() => setFrameAsk((n) => n + 1), [placeKey, env, picks]);
  const framedAsk = useRef(0);
  useEffect(() => {
    if (!frameAsk || framedAsk.current === frameAsk || folded(flow?.nodes ?? [])) return;
    framedAsk.current = frameAsk;
    const ids = frameFor(model, ix, place, steps);
    setFraming((f) => ({ ids: ids && ids.length ? ids : null, key: f.key + 1 }));
  }, [frameAsk, folded, flow, model, ix, place, steps]);

  // Find: what it found, with what it talks to.
  useEffect(() => {
    if (!found || folded([found])) return;
    const l = litBy(model, ix, { node: found });
    const ids = l ? [...l.tiles] : drawnFor(model, ix, found);
    setFraming((f) => ({ ids: ids.length ? ids : null, key: f.key + 1, remember: true }));
    setFound(null);
  }, [found, folded, model, ix]);

  // A component opened from far out (or off screen): it and its neighbours.
  useEffect(() => {
    if (!readable || folded([readable])) return;
    const l = litBy(model, ix, { node: readable });
    setFraming((f) => ({ ids: l ? [...l.tiles] : null, key: f.key + 1, onlyIfBelow: 0.8, remember: true }));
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

  // What needs attention opened over the account frames it beside the list, once.
  useEffect(() => {
    if (attention && place.kind === "overview") setPicks((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attention]);

  const reframe = useCallback(() => setPicks((n) => n + 1), []);
  return { framing, reframe, find: setFound, read: setReadable };
}
