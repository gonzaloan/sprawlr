import { useEffect, useState } from "react";
import type { Design } from "../../domain";
import { useBackend, type DesignCode } from "../../platform";
import { whileBusy } from "../../ui/busy";
import { Icon } from "../../ui/Icon";

/** What the drawing is for, always at hand: its code, to save (a folder on the desktop, a .zip on the web), or what stops it. */
export function SaveBar({ design, code, problem }: { design: Design; code: DesignCode | null; problem: string | null }) {
  const backend = useBackend();
  const folders = backend.can.designToFolder;
  const [saved, setSaved] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setSaved(null);
    setFailed(null);
  }, [design]);

  const save = async () => {
    setSaving(true);
    setFailed(null);
    try {
      const r = await backend.saveDesignCode(design);
      if (r) setSaved(r.dir);
    } catch (e) {
      setFailed(String(e));
    } finally {
      setSaving(false);
    }
  };

  const wrong = problem ?? failed;
  const resources = code && `${code.summary.resources} ${code.summary.resources === 1 ? "resource" : "resources"}, permissions included`;
  return (
    <footer className="savebar">
      <p className={`small${wrong ? " design__problem" : " muted"}`} aria-live="polite">
        {wrong ?? (saved ? `${folders ? "Written to" : "Downloaded"} ${saved}. Its README.md says how to deploy it.` : resources)}
      </p>
      <button className="btn" disabled={!code} {...whileBusy(saving, save)}>
        <Icon name="save" />
        {saving ? "Saving…" : folders ? "Save to a folder" : "Download the code"}
      </button>
    </footer>
  );
}
