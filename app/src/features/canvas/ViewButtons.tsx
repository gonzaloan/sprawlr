import type { MutableRefObject } from "react";
import { ControlButton, Controls, useReactFlow, useStore, useStoreApi } from "@xyflow/react";
import { Icon } from "../../ui/Icon";
import { reducedMotion } from "./motion";
import { zoomAbout } from "./zoom";

/** One click on a zoom button: quick, but seen moving. */
const STEP = 160;
const CLOSER = 1.2;

interface Props {
  /** The panel covers this much of the canvas's right edge: the buttons sit beside it, not under it. */
  coveredRight: number;
  coveredBottom: number;
  userMoved: MutableRefObject<boolean>;
  onFit: () => void;
}

/** Closer, further out, and all of what is on screen at once. */
export function ViewButtons({ coveredRight, coveredBottom, userMoved, onFit }: Props) {
  const rf = useReactFlow();
  const canvas = useStoreApi();
  const closest = useStore((s) => s.transform[2] >= s.maxZoom);
  const furthest = useStore((s) => s.transform[2] <= s.minZoom);
  // About the middle of what the panel leaves in view, so what is there doesn't slide under it.
  const zoom = (by: number) => {
    userMoved.current = true;
    const { width, height, minZoom, maxZoom } = canvas.getState();
    const middle = { x: (width - coveredRight) / 2, y: (height - coveredBottom) / 2 };
    rf.setViewport(zoomAbout(rf.getViewport(), by, middle, minZoom, maxZoom), { duration: reducedMotion() ? 0 : STEP });
  };
  return (
    <Controls showZoom={false} showInteractive={false} showFitView={false} position="bottom-right" style={{ right: coveredRight }}>
      <ControlButton onClick={() => zoom(CLOSER)} disabled={closest} title="Zoom in" aria-label="Zoom in">
        <Icon name="closer" />
      </ControlButton>
      <ControlButton onClick={() => zoom(1 / CLOSER)} disabled={furthest} title="Zoom out" aria-label="Zoom out">
        <Icon name="further" />
      </ControlButton>
      <ControlButton onClick={onFit} title="Fit to screen" aria-label="Fit to screen">
        <Icon name="frame" />
      </ControlButton>
    </Controls>
  );
}
