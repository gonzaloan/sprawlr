import { useEffect, useMemo } from "react";
import { useStore, useStoreApi } from "@xyflow/react";
import type { Layout } from "./elk";
import { panLimits, spanOf } from "./panning";

/** Moved however far, the diagram never leaves the canvas empty: a wheel turned too long stops at its edge. */
export function PanLimits({ layout, coveredRight, coveredBottom }: { layout: Layout; coveredRight: number; coveredBottom: number }) {
  const store = useStoreApi();
  const width = useStore((s) => s.width);
  const height = useStore((s) => s.height);
  const zoom = useStore((s) => s.transform[2]);
  const span = useMemo(() => spanOf(layout), [layout]);
  useEffect(() => {
    if (width && height) store.getState().setTranslateExtent(panLimits(span, { width, height, coveredRight, coveredBottom, zoom }));
  }, [store, span, width, height, coveredRight, coveredBottom, zoom]);
  return null;
}
