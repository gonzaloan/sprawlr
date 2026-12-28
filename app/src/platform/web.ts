// Browser adapter for the public demo: no AWS, no file system, no tray. A design's code is written
// in the page, by the same generator compiled to WebAssembly. `?view=tray` previews the tray popover
// on the demo account.
import { designSlug, type Design, type Snapshot } from "../domain";
import type { Backend, RefreshState } from "./backend";
import { askGenerator, generator } from "./designWasm";
import { keepDesign, keptDesign } from "./kept";
import { zip } from "./zip";

const desktopOnly = (what: string) => () => Promise.reject(new Error(`${what} needs the desktop app.`));
const never = async () => () => {};
/** Today, for the files' headers, as the desktop app and the CLI date them: in UTC. */
const today = () => new Date().toISOString().slice(0, 10);
const designCode = async (design: Design) => askGenerator(await generator(), design, today());

const IDLE: RefreshState = { state: "idle", next_at: null, background: false, paused: false, reads_error_logs: false, warnings: 0 };

export function webBackend(demo: Snapshot): Backend {
  return {
    can: { scan: false, saveDocsToFolder: false, exportCode: false, designToFolder: false, tray: false, openInAws: false, readErrors: false, historyKeys: false },
    view: async () => (new URLSearchParams(window.location.search).get("view") === "tray" ? "tray" : "main"),
    listProfiles: async () => [],
    scan: desktopOnly("Scanning an account"),
    refreshHealth: desktopOnly("Refreshing"),
    openInAws: desktopOnly("Opening AWS"),
    readComponentErrors: desktopOnly("Reading logs"),
    // The tray preview reads the demo as if it were the stored scan.
    lastSnapshot: async () => (new URLSearchParams(window.location.search).get("view") === "tray" ? demo : null),
    saveDocs: async () => null,
    exportCode: desktopOnly("Exporting as code"),
    designCode,
    // The browser has no folders to write: the code comes as one .zip, its folders inside.
    saveDesignCode: async (design) => {
      const code = await designCode(design);
      const name = designSlug(design.name);
      download(`${name}.zip`, zip(name, code.files), "application/zip");
      return { dir: `${name}.zip`, summary: code.summary };
    },
    keptDesign,
    keepDesign,
    onExportProgress: never,
    onProgress: never,
    refreshStored: desktopOnly("Refreshing"),
    refreshState: async () => IDLE,
    onRefreshState: never,
    onSnapshotChanged: never,
    onOpenTarget: never,
    onPopoverShown: never,
    openMain: async () => {},
    hidePopover: async () => {},
    settings: async () => null,
    saveSettings: desktopOnly("Settings"),
  };
}

/** Browser download of one file (the web demo's way of saving). */
export function download(name: string, body: string | Uint8Array, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([body as BlobPart], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
