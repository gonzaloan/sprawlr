// What this device keeps between sessions for the UI itself (not scans: those are the store's).
// Storage can be missing or blocked (private windows): then nothing is kept, and nothing fails.
const DESIGN = "sprawlr.design";

export function keptDesign(): string | null {
  try {
    return localStorage.getItem(DESIGN);
  } catch {
    return null;
  }
}

export function keepDesign(text: string): void {
  try {
    localStorage.setItem(DESIGN, text);
  } catch {
    // Nowhere to keep it: the drawing lasts as long as the window.
  }
}
