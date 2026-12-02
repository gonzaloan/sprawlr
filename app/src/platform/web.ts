// Browser adapter for the public demo: no AWS, no file system, no tray. `?view=tray` previews
// the tray popover on the demo account.
import type { Snapshot } from "../domain";
import type { Backend, RefreshState } from "./backend";
import { keepDesign, keptDesign } from "./kept";

const desktopOnly = (what: string) => () => Promise.reject(new Error(`${what} needs the desktop app.`));
const never = async () => () => {};
const IDLE: RefreshState = { state: "idle", next_at: null, background: false, paused: false, reads_error_logs: false, warnings: 0 };

export function webBackend(demo: Snapshot): Backend {
  return {
    can: { scan: false, saveDocsToFolder: false, exportCode: false, designCode: false, tray: false, historyKeys: false },
    view: async () => (new URLSearchParams(window.location.search).get("view") === "tray" ? "tray" : "main"),
    listProfiles: async () => [],
    scan: desktopOnly("Scanning an account"),
    refreshHealth: desktopOnly("Refreshing"),
    // The tray preview reads the demo as if it were the stored scan.
    lastSnapshot: async () => (new URLSearchParams(window.location.search).get("view") === "tray" ? demo : null),
    saveDocs: async () => null,
    exportCode: desktopOnly("Exporting as code"),
    designCode: desktopOnly("Writing the code"),
    saveDesignCode: desktopOnly("Writing the code"),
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
export function download(name: string, text: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
