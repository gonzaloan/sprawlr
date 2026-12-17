import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCamera } from "./useCamera";
import { useWhereabouts } from "./useWhereabouts";
import { usePanelFocus } from "./usePanelFocus";
import type { Snapshot, Target } from "../domain";
import { DEMO, useBackend } from "../platform";
import {
  actNow as actNowOf,
  actNowText,
  apps as appSummaries,
  attentionOf,
  attentionTone,
  backTo as backToOf,
  breaksOnDiagram,
  breakingTiles,
  buildIndex,
  displayName,
  canvasModel,
  capacityIndex,
  connectionOf,
  drawnFor,
  envChoices,
  firstEnv,
  fromHash,
  envName,
  exportScopeOf,
  flowErrors,
  flowSteps,
  flowsIn,
  groupOf,
  drawnInAnother,
  flowItems,
  flowMarks,
  notToldByFlow,
  HOME,
  insightsOf,
  lineFor,
  litBy,
  ownLight,
  panelFor,
  switchedTo,
  resolve,
  stepBack,
  withoutLine,
  stepBadges,
  tileSignals,
  toHash,
  unusedIn,
  type Opened,
  type Place,
  type Whereabouts,
} from "../domain";
import { Briefing } from "../features/briefing/Briefing";
import { forgetListPlace } from "../features/briefing/listPlace";
import { Cleanup } from "../features/cleanup/Cleanup";
import { AppPanel } from "../features/apps/AppPanel";
import { CanvasView, type Lit } from "../features/canvas/CanvasView";
import { ConnectionPanel } from "../features/canvas/ConnectionPanel";
import { Legend } from "../features/canvas/Legend";
import { StepsPanel } from "../features/canvas/StepsPanel";
import { DesignStage } from "../features/design/DesignStage";
import { Details } from "../features/details/Details";
import { ExportDialog } from "../features/export/ExportDialog";
import { ExportItems } from "../features/export/ExportItems";
import { ScanPanel } from "../features/scan/ScanPanel";
import { Rail } from "../features/shell/Rail";
import { TopBar } from "../features/shell/TopBar";

// Says on the first screen that what is drawn is made up.
const DEMO_SOURCE = "Demo account (fictional)";
const PANEL_WIDTH = 400;
/** Drawing: the panel holds the code, so it is wider; a design has few tiles and fits beside it. */
const DESIGN_PANEL_WIDTH = 600;
/** Below this the panel is a sheet at the bottom and covers nothing on the right. */
const NARROW = "(max-width: 900px)";
// In a narrow window the panel is a sheet over the bottom of the screen (`.sidepanel` in styles.css).
const SHEET = 0.5;
const sheetHeight = () => Math.round(window.innerHeight * SHEET);

export default function App() {
  const backend = useBackend();
  const [snap, setSnap] = useState<Snapshot>(DEMO);
  const [source, setSource] = useState(DEMO_SOURCE);
  const [fromScan, setFromScan] = useState(false);
  const ix = useMemo(() => buildIndex(snap), [snap]);
  const ins = useMemo(() => insightsOf(snap), [snap]);
  const envs = useMemo(() => envChoices(ix), [ix]);
  // The environment a link or a reload names, else the first one.
  const [envPick, setEnv] = useState<string | null>(() => {
    const named = fromHash(window.location.hash).env;
    return named === undefined ? firstEnv(envs) : named;
  });
  // A short word on what changed on its own: the environment switched for Find, a place another environment lacks closed.
  const [notice, setNotice] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  // Find switched the environment to show what it found: closing it goes back to the one before.
  const envBack = useRef<{ env: string; node: string } | null>(null);
  // Where each environment was left, to come back to it.
  const leftIn = useRef(new Map<string, Whereabouts>());
  // An environment this snapshot no longer offers (after a refresh or another scan) shows them all.
  const env = envPick && envs.includes(envPick) ? envPick : null;
  const envNow = useRef(envPick);
  envNow.current = envPick;
  // Every step carries the environment shown, so a reload, a link, Back and Forward keep it.
  const nav = useWhereabouts((w) => {
    const k = resolve(ix, ins.flows, w);
    return k.env === undefined ? { ...k, env: envNow.current } : k;
  }, backend.can.historyKeys);
  const { place, selected, attention } = nav.here;
  const selectedLine = nav.here.line ?? null;

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [hotStep, setHotStep] = useState<number | null>(null);
  const [hotItem, setHotItem] = useState<string[] | null>(null);
  const [blastOn, setBlastOn] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Desktop: reopen the last scan instead of the demo.
  useEffect(() => {
    backend
      .lastSnapshot()
      .then((s) => s && load(s, `Last scan, ${new Date(s.taken_at).toLocaleString()}`, true))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The tray: a new snapshot replaces the one on screen when that is the stored scan, keeping
  // place and selection. Opening an item from the popover switches to the stored scan first.
  const live = useRef({ fromScan, openTarget: (_t: Target) => {} });
  live.current.fromScan = fromScan;
  useEffect(() => {
    if (!backend.can.tray) return;
    const stops = [
      backend.onSnapshotChanged((s) => {
        if (!live.current.fromScan) return;
        setSnap(s);
        setSource(`Last scan, ${new Date(s.taken_at).toLocaleString()}`);
      }),
      backend.onOpenTarget((t) => live.current.openTarget(t)),
    ];
    return () => stops.forEach((p) => p.then((stop) => stop()));
  }, [backend]);

  // A new snapshot on screen: keep the whereabouts to what it has, and the groups opened that it still has.
  useEffect(() => {
    const k = resolve(ix, ins.flows, nav.here);
    if (toHash(k) !== toHash(nav.here)) nav.replace(k);
    setKept((kept) => new Set([...kept].filter((id) => ix.byId.has(id))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ix]);

  // A component opened from Find, a link or Back can be outside the environment shown.
  useEffect(() => {
    const n = selected ? ix.byId.get(selected) : undefined;
    if (n?.env && env && envName(n.env.value) !== env) setEnv(null);
  }, [selected, env, ix]);

  // The environment picked here: the URL says so, on the same step. What it says is the pick, kept
  // even while this snapshot lacks it, so a reload or another scan that has it shows it again.
  useEffect(() => {
    if (nav.here.env !== envPick) nav.replace({ ...nav.here, env: envPick });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envPick]);
  // Back or Forward to a step of another environment shows it. The URL is read only then and on
  // opening, so the two never write each other.
  const envInUrl = nav.here.env;
  useEffect(() => {
    if (nav.popped && envInUrl !== undefined) setEnv(envInUrl);
  }, [envInUrl, nav.popped]);

  useEffect(() => setBlastOn(false), [selected]);
  // What Find showed in another environment closes: the environment before comes back.
  useEffect(() => {
    const b = envBack.current;
    if (!b || selected === b.node) return;
    envBack.current = null;
    setNotice(null);
    if (!selected) setEnv(b.env);
  }, [selected]);
  // A word that needs no answer goes by itself.
  useEffect(() => {
    if (!notice || notice.action) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  // A line's panel belongs to the view it was opened in.
  const placeKey = JSON.stringify(place);
  // What the pointer lit in a list goes when the list does: a click on an item unmounts it before the pointer leaves.
  useEffect(() => {
    setHotItem(null);
    setHotStep(null);
  }, [selected, placeKey, attention]);

  const fs = useMemo(() => snap.findings ?? [], [snap]);
  const apps = useMemo(() => appSummaries(ix, env, fs), [ix, env, fs]);
  const appNames = useMemo(() => apps.map((a) => a.name), [apps]);
  const caps = useMemo(() => capacityIndex(ins), [ins]);
  const flows = useMemo(() => flowsIn(ins.flows, env), [ins, env]);
  const flow = place.kind === "flow" ? ins.flows.find((f) => f.id === place.id) : undefined;
  const steps = useMemo(() => (flow ? flowSteps(ix, flow) : []), [ix, flow]);

  // Connections only IAM allows are drawn for components known from IAM alone; a component's panel says the rest.
  const model = useMemo(() => canvasModel(ix, { env, flows, expanded, open: kept }), [ix, env, flows, expanded, kept]);

  // A group opens for a flow or a selection that needs a member of it, and stays open so the
  // diagram doesn't jump back. Only then: anything else keeps the layout as it is.
  useEffect(() => {
    const need = [...(flow?.nodes ?? []), ...(selected ? [selected] : [])].filter(
      (id) => !kept.has(id) && !!model.drawnAs.get(id)?.startsWith("group:"),
    );
    if (need.length) setKept((k) => new Set([...k, ...need]));
  }, [flow, selected, kept, model]);
  const camera = useCamera({ model, ix, place, steps, flow, selected: selected ?? null, attention, env });
  const appShown = place.kind === "app" ? place.name : null;
  const unused = useMemo(() => unusedIn(ix, ins, env), [ix, ins, env]);
  const needsHere = useMemo(() => attentionOf(ix, ins, fs, { env, app: null }), [ix, ins, fs, env]);
  const toActOn = useMemo(() => actNowOf(needsHere), [needsHere]);
  // A flow is marked as the list marks what it is about, so the two never disagree.
  const flowHealth = useMemo(() => flowMarks(flows, needsHere), [flows, needsHere]);
  const needs = useMemo(() => (appShown ? attentionOf(ix, ins, fs, { env, app: appShown }) : needsHere), [ix, ins, fs, env, appShown, needsHere]);
  const signals = useMemo(() => tileSignals(model, ix, needsHere.items, snap.changes), [model, ix, needsHere, snap]);

  // What is probably not needed lights only what of it is drawn; when none is, the diagram stays as it is.
  const cleanupLit = useMemo(() => {
    const drawn = unused.flatMap((l) => drawnFor(model, ix, l.node));
    return drawn.length ? litBy(model, ix, { nodes: drawn }) : null;
  }, [model, ix, unused]);

  const lit: Lit | null = useMemo(() => {
    // An item of a list lights what it is about while the pointer is on it, over anything, without moving the diagram.
    // One about nothing drawn here leaves the diagram as it is, rather than dimming all of it.
    const hot = hotItem?.flatMap((id) => drawnFor(model, ix, id)) ?? [];
    if (hot.length) return { ...litBy(model, ix, { nodes: hot })!, transient: true };
    const placeLit = flow
      ? litBy(model, ix, { flow, steps })
      : place.kind === "app"
        ? litBy(model, ix, { app: place.name })
        : place.kind === "cleanup"
          ? cleanupLit
          : null;
    // A component picked outside what the place lights is lit itself, so it never opens dimmed; closing it relights the place.
    const own = ownLight(model, ix, placeLit, selected);
    return own ? { ...own, labels: true } : placeLit;
  }, [model, ix, flow, steps, place, selected, cleanupLit, hotItem]);

  const badges = useMemo(() => (flow ? stepBadges(model, steps) : new Map<string, number[]>()), [model, flow, steps]);
  const hotLine = useMemo(() => (hotStep === null ? null : ([...badges.entries()].find(([, ns]) => ns.includes(hotStep))?.[0] ?? null)), [badges, hotStep]);
  // Lines whose step lands on a component with errors in the flow's logs.
  const errors = useMemo(() => (flow ? flowErrors(flow, steps) : null), [flow, steps]);
  const failing = useMemo(
    () => new Set([...badges.entries()].filter(([, n]) => n.some((x) => errors?.failingSteps.has(x))).map(([id]) => id)),
    [badges, errors],
  );
  const connection = useMemo(() => (selectedLine ? connectionOf(model, ix, selectedLine) : null), [selectedLine, model, ix]);
  // What the selected component's failure breaks: listed in its panel, ringed when asked.
  const breaks = useMemo(() => (selected ? breaksOnDiagram(model, ix, selected) : []), [selected, model, ix]);
  const blast = useMemo(() => {
    if (!blastOn || !selected) return null;
    return breakingTiles(model, ix, selected);
  }, [blastOn, selected, ix, model]);

  // Stable callbacks for the diagram's tiles: hovering must not rebuild every tile.
  const here = useRef(nav.here);
  here.current = nav.here;
  const navGo = nav.go;
  // Going anywhere else closes a line's panel.
  const go = (w: Partial<Whereabouts>) => navGo({ ...withoutLine(here.current), ...w });
  // A line's panel is a step of its own: Back closes it, as Escape and its back link do.
  const openLine = useCallback((id: string | null) => navGo(id ? { ...here.current, line: id } : withoutLine(here.current)), [navGo]);
  // A flow or Probably not needed opened from What needs attention offers the way back to it.
  const [fromList, setFromList] = useState<{ place: string; origin: Whereabouts } | null>(null);
  const pickPlace = (p: Place, selected: string | null = null) => {
    navGo({ place: p, selected, attention: false });
    camera.reframe();
    setFromList(null);
  };
  // What needs attention opened from the rail or a link starts at its top; coming back from an item doesn't.
  const openList = (w: Partial<Whereabouts>) => {
    forgetListPlace();
    go(w);
  };
  const openFromList = (p: Place, selected: string | null = null) => {
    // Back to the list exactly as it was: Back in history would reopen whatever was closed since.
    const origin = here.current;
    camera.leaveList();
    pickPlace(p, selected);
    setFromList({ place: JSON.stringify(p), origin });
  };

  // Back to the list a place was opened from: the view it was left with comes back.
  const toList = camera.backToList;
  // In a drawing, picking a component is not a step of history: Back leaves the drawing, Undo undoes edits.
  const select = useCallback(
    (id: string | null) => (here.current.place.kind === "design" ? nav.replace : navGo)({ ...withoutLine(here.current), selected: id }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navGo],
  );
  // Opening a component from far out brings it and its neighbours close enough to read.
  const read = camera.read;
  const pick = useCallback(
    (id: string | null) => {
      select(id);
      if (id) read(id);
    },
    [select, read],
  );
  // Back or Forward landing on another component brings it close too, as opening it did. Closing a
  // line goes Back to the same component: that moves nothing.
  const lastSelected = useRef(selected);
  useEffect(() => {
    const changed = lastSelected.current !== selected;
    lastSelected.current = selected;
    if (nav.popped && changed && selected) read(selected);
  }, [nav.popped, selected, read]);
  const find = (id: string) => {
    // Found in another environment: show them all before framing it, or the switch would frame the account again.
    // Not drawn in this environment (another one's, or one with none that nothing here uses): all of them are shown.
    const n = ix.byId.get(id);
    // Another environment's resource switches to it; a role or a security group, never a tile, and
    // one with no environment that isn't drawn here stay, and the panel says so.
    const switching = !!(n?.env && env && drawnInAnother(n, env));
    if (switching && n?.env) {
      // Its own environment when it is one to switch to (calmer than redrawing them all), every one otherwise.
      const own = envs.includes(envName(n.env.value)) ? envName(n.env.value) : null;
      envBack.current = { env, node: id };
      setEnv(own);
      setNotice({
        text: `${displayName(n)} is in ${envName(n.env.value)}: ${own ? `${own} is shown` : "every environment is shown"}.`,
        action: { label: `Back to ${env}`, run: () => go({ selected: null }) },
      });
    }
    // Found where the diagram is: picked in the place on screen (an app, a flow), so closing it goes back there.
    navGo({ place: switching ? { kind: "overview" } : place, selected: id, attention: false });
    camera.find(id);
  };
  const openGroup = useCallback((id: string) => setExpanded((e) => new Set([...e, id])), []);

  // Back in history landing on the list a place was opened from: its view comes back, as with Escape.
  const lastPlace = useRef(placeKey);
  useEffect(() => {
    if (fromList && lastPlace.current === fromList.place && placeKey === JSON.stringify(fromList.origin.place)) toList();
    lastPlace.current = placeKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey]);

  // Escape closes a line's panel, then the component, then what needs attention, then the flow or app.
  const cameFrom = useRef(fromList);
  cameFrom.current = fromList;
  // What Escape and a panel's × both do: close the panel on top, back to the list it came from if any.
  const closeTop = useRef(() => {});
  closeTop.current = () => {
    const list = cameFrom.current;
    const origin = list && list.place === JSON.stringify(here.current.place) ? list.origin : null;
    const back = stepBack(here.current, origin);
    if (back && back === origin) toList();
    // In a drawing, letting go of a component is not a step Back would reopen.
    if (back) (here.current.place.kind === "design" ? nav.replace : navGo)(back);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target;
      if (t instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      // A dialog closes itself on Escape; the place behind it stays.
      if (document.querySelector("dialog[open]")) return;
      closeTop.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const load = (s: Snapshot, src: string, scanned = false) => {
    setSnap(s);
    camera.reframe();
    setSource(src);
    setFromScan(scanned);
    const e = envChoices(buildIndex(s));
    setEnv(firstEnv(e));
    nav.replace(HOME);
  };

  // An item opened from the tray popover, waiting for the stored scan to be on screen.
  const [pending, setPending] = useState<Target | null>(null);
  live.current.openTarget = async (t: Target) => {
    if (!live.current.fromScan) {
      const s = await backend.lastSnapshot().catch(() => null);
      if (!s) return;
      load(s, `Last scan, ${new Date(s.taken_at).toLocaleString()}`, true);
    }
    setPending(t);
  };
  useEffect(() => {
    if (!pending || !fromScan) return;
    setPending(null);
    if (pending.type === "flow") pickPlace({ kind: "flow", id: pending.id });
    else if (pending.type === "cleanup") pickPlace({ kind: "cleanup" });
    else find(pending.id);
    // Runs once the stored scan (and its index) is on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, fromScan, ix]);

  const appSummary = appShown ? apps.find((a) => a.name === appShown) : undefined;
  const designing = place.kind === "design";
  const opened: Opened = {
    designing,
    line: !!connection,
    selected: !!selected && ix.byId.has(selected),
    attention,
    flow: flow?.name ?? null,
    cleanup: place.kind === "cleanup",
    app: appSummary?.name ?? null,
  };
  const panel = panelFor(opened);
  usePanelFocus(panel ? `${panel}:${placeKey}:${selected ?? ""}:${selectedLine ?? ""}` : null, panel === "attention");
  // A line opened while a component is open goes back to that component; otherwise to the place.
  const selectedNode = selected ? ix.byId.get(selected) : undefined;
  const backTo = backToOf(opened);
  const exportScope = exportScopeOf(place);
  const empty = model.roots.length === 0;
  const actNow = needsHere.items.filter((x) => x.priority === "high").length;
  // An app is marked the way its components are: red to act on now, amber to plan for.
  const appTones = useMemo(
    () => new Map(apps.map((a) => [a.name, attentionTone(attentionOf(ix, ins, fs, { env, app: a.name }))] as const)),
    [apps, ix, ins, fs, env],
  );
  const scope = [appShown, env ?? (appShown ? null : "the whole account")].filter(Boolean).join(" in ");
  const heading = designing
    ? "Design a service"
    : place.kind === "app" ? `${place.name} on the diagram` : flow ? `${flow.name}, step by step` : place.kind === "cleanup" ? "Probably not needed" : "The whole account";

  return (
    <div className={`shell${panel || designing ? " shell--panel" : ""}`}>
      <TopBar
        ix={ix}
        source={source}
        scan={<ScanPanel current={snap} fromScan={fromScan} onLoad={load} onDemo={snap === DEMO ? undefined : () => load(DEMO, DEMO_SOURCE)} />}
        demo={snap === DEMO}
        canScan={backend.can.scan}
        canBack={nav.canBack}
        canForward={nav.canForward}
        onBack={nav.back}
        onForward={nav.forward}
        onFind={find}
        drawn={(id) => model.drawnAs.has(id)}
        envs={envs}
        env={env}
        onEnv={(e) => {
          // Coming back to an environment comes back to where it was left; otherwise the same
          // component of the other one opens, and what it lacks closes with a word, instead of dimming everything.
          leftIn.current.set(env ?? "", nav.here);
          const to = switchedTo(ix, ins.flows, nav.here, e, leftIn.current.get(e ?? ""));
          setEnv(e);
          envBack.current = null;
          setNotice(to.closed ? { text: `${to.closed} isn't in ${e}.` } : null);
          if (toHash(to.here) !== toHash(nav.here)) nav.replace(to.here);
        }}
        attention={actNow}
        attentionOn={panel === "attention"}
        onAttention={() => openList({ attention: panel !== "attention", selected: null })}
        exports={<ExportItems snapshot={snap} demo={snap === DEMO} code={exportScope} onCode={() => setExporting(true)} />}
        designing={designing}
      />

      {/* While drawing, the account's flows and apps step aside, as the top bar's tools do. */}
      <Rail place={place} flows={designing ? [] : flows} flowHealth={flowHealth} apps={designing ? [] : apps} appTones={appTones} onPlace={pickPlace} env={env} />

      <main className="stage">
        <h1 className="sr-only">{heading}</h1>
        {/* What to act on now, said over the account as it opens: each part opens what it is about. */}
        {!notice && !designing && place.kind === "overview" && !selected && !attention && toActOn.first.length > 0 && (
          <p className="notice notice--now small" role="status">
            <strong>Act now:</strong>{" "}
            {toActOn.first.map((x, i) => (
              <span key={x.key}>
                {i > 0 && " · "}
                <button className="linkish" onClick={() => ("flow" in x.open ? pickPlace({ kind: "flow", id: x.open.flow }, x.open.node) : pick(x.open.node))}>
                  {actNowText(x)}
                </button>
              </span>
            ))}
            {toActOn.more > 0 && (
              <>
                {" · "}
                <button className="linkish" onClick={() => openList({ attention: true, selected: null })}>
                  {toActOn.more} more
                </button>
              </>
            )}
          </p>
        )}
        {notice && (
          <p className="notice small" role="status">
            {notice.text}{" "}
            {notice.action && (
              <button className="linkish" onClick={notice.action.run}>
                {notice.action.label}
              </button>
            )}
          </p>
        )}
        {designing ? (
          <DesignStage
            account={ix}
            apps={appNames}
            env={env}
            selected={selected}
            onSelect={select}
            coveredRight={window.matchMedia(NARROW).matches ? 0 : DESIGN_PANEL_WIDTH}
            coveredBottom={window.matchMedia(NARROW).matches ? sheetHeight() : 0}
            onClose={() => pickPlace({ kind: "overview" })}
          />
        ) : empty ? (
          <div className="empty">
            <p>{env ? "Nothing in this environment yet. Pick another environment or scan more regions." : "Nothing here yet. Scan more regions, or open another snapshot."}</p>
          </div>
        ) : (
          <CanvasView
            model={model}
            lit={lit}
            flow={!!flow}
            badges={badges}
            hotLine={hotLine}
            selected={selected}
            blast={blast}
            failing={failing}
            selectedLine={selectedLine}
            signals={signals}
            onPickLine={openLine}
            framing={camera.framing}
            coveredRight={panel && !window.matchMedia(NARROW).matches ? PANEL_WIDTH : 0}
            coveredBottom={panel && window.matchMedia(NARROW).matches ? sheetHeight() : 0}
            onPick={pick}
            onOpenGroup={openGroup}
            onReframe={camera.reframe}
          >
            <Legend lines={model.lines} />
          </CanvasView>
        )}

        {panel === "details" && selected && (
          <div className="sidepanel">
            {backTo && (
              <button className="sidepanel__back" onClick={() => select(null)} aria-label={`Back to ${backTo}`}>
                ← {backTo}
              </button>
            )}
            <Details
              ix={ix}
              id={selected}
              findings={fs}
              drawn={drawnFor(model, ix, selected).length > 0}
              env={env}
              onShowAll={drawnInAnother(ix.byId.get(selected)!, env) ? () => setEnv(null) : undefined}
              dependents={breaks.length}
              insights={needsHere.items.filter((x) => x.nodes.includes(selected))}
              breaks={blastOn ? breaks : null}
              onBlast={() => {
                setBlastOn(!blastOn);
                // What breaks is framed with it, so its ring isn't off screen.
                const ids = [...breakingTiles(model, ix, selected)];
                if (!blastOn && ids.length) camera.show([...drawnFor(model, ix, selected), ...ids]);
              }}
              onSelect={pick}
              onWhy={(e) => {
                const id = lineFor(model, ix, e);
                if (id) openLine(id);
              }}
              // × closes the panel on top, as Escape does: a list it was opened from comes back.
              onClose={backTo ? undefined : () => go({ selected: null })}
              capacity={caps.get(selected)}
              lifecycle={ins.lifecycle.find((l) => l.node === selected)}
              flows={ins.flows.filter((f) => f.nodes.includes(selected))}
              onFlow={(id) => pickPlace({ kind: "flow", id })}
            />
          </div>
        )}
        {panel === "connection" && connection && (
          <div className="sidepanel">
            {(selectedNode || backTo) && (
              <button className="sidepanel__back" onClick={() => openLine(null)} aria-label={`Back to ${selectedNode ? displayName(selectedNode) : backTo}`}>
                ← {selectedNode ? displayName(selectedNode) : backTo}
              </button>
            )}
            <ConnectionPanel
              ix={ix}
              connection={connection}
              env={env}
              groupName={(id) => groupOf(model, id)?.label}
              shownFlow={place.kind === "flow" ? place.id : undefined}
              onNode={pick}
              onFlow={(id) => pickPlace({ kind: "flow", id })}
              onClose={selectedNode || backTo ? undefined : () => openLine(null)}
            />
          </div>
        )}
        {panel === "app" && appSummary && (
          <div className="sidepanel">
            <AppPanel
              app={appSummary}
              env={env}
              flows={flows.filter((f) => f.nodes.some((id) => ix.byId.get(id)?.app?.value === appSummary.name))}
              flowHealth={flowHealth}
              attention={needs}
              // The desktop app reads an app's configuration to write its code; the demo has nothing to export.
              onCode={exportScope && backend.can.exportCode ? () => setExporting(true) : undefined}
              onFlow={(id) => pickPlace({ kind: "flow", id })}
              onItem={(o) => ("flow" in o ? pickPlace({ kind: "flow", id: o.flow }, o.node) : pick(o.node))}
              onHover={setHotItem}
              onAttention={() => openList({ attention: true })}
              onClose={() => closeTop.current()}
            />
          </div>
        )}
        {panel === "steps" && flow && (
          <div className="sidepanel">
            {fromList?.place === placeKey && (
              <button className="sidepanel__back" onClick={() => (toList(), navGo(fromList.origin))} aria-label="Back to What needs attention">
                ← What needs attention
              </button>
            )}
            <StepsPanel
              ix={ix}
              flow={flow}
              steps={steps}
              capacity={caps}
              hot={hotStep}
              onHot={setHotStep}
              onNode={pick}
              flows={ins.flows}
              also={flowItems(flow, needsHere).filter(notToldByFlow)}
              onClose={fromList?.place === placeKey ? undefined : () => closeTop.current()}
            />
          </div>
        )}
        {panel === "cleanup" && (
          <div className="sidepanel">
            {fromList?.place === placeKey && (
              <button className="sidepanel__back" onClick={() => (toList(), navGo(fromList.origin))} aria-label="Back to What needs attention">
                ← What needs attention
              </button>
            )}
            <Cleanup
              ix={ix}
              items={unused}
              onDiagram={(id) => model.drawnAs.has(id)}
              onShow={pick}
              onClose={fromList?.place === placeKey ? undefined : () => closeTop.current()}
            />
          </div>
        )}
        {panel === "attention" && (
          <div className="sidepanel">
            <Briefing
              ix={ix}
              attention={needs}
              scope={scope}
              cleanupIn={appShown ? (env ?? "the whole account") : undefined}
              changes={snap.changes}
              onNode={pick}
              onFlow={(id, node) => openFromList({ kind: "flow", id }, node)}
              onCleanup={() => openFromList({ kind: "cleanup" })}
              onClose={() => go({ attention: false })}
              onHover={setHotItem}
            />
          </div>
        )}
      </main>

      {exporting && exportScope && <ExportDialog scope={exportScope} snapshot={snap} demo={snap === DEMO} onClose={() => setExporting(false)} />}
    </div>
  );
}
