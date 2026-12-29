import { useEffect, useState } from "react";
import { checkDesign, type Design } from "../../domain";
import { useBackend, type DesignCode } from "../../platform";

/** The code of the drawing as it stands, written as it is drawn, or what is wrong with it. */
export function useDesignCode(design: Design) {
  const backend = useBackend();
  const problem = checkDesign(design);
  const [code, setCode] = useState<DesignCode | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (problem) return setCode(null);
    let live = true;
    backend
      .designCode(design)
      .then((c) => live && setCode(c))
      // What the generator says wins over the panel's own checks; no code is shown that isn't this design's.
      .catch((e) => live && (setCode(null), setError(String(e))));
    return () => {
      live = false;
    };
  }, [design, problem, backend]);

  return { code, problem: problem ?? error };
}
