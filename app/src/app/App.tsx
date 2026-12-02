import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCamera } from "./useCamera";
import { useWhereabouts } from "./useWhereabouts";
import type { Snapshot, Target } from "../domain";
import { DEMO, useBackend } from "../platform";
import {
  apps as appSummaries,
  attentionOf,
  attentionTone,
  backTo as backToOf,
  blastRadius,
  buildIndex,
  displayName,
  canvasModel,
  capacityIndex,
  connectionOf,
  drawnFor,
  envChoices,
  envName,
  exportScopeOf,
  flowErrors,
  flowSteps,
  flowsIn,
  groupOf,
  HOME,
  insightsOf,
  lineFor,
  litBy,
  panelFor,
  placeIn,
  resolve,
  stepBack,
  stepBadges,
  tileSignals,
  toHash,
  unusedIn,
  type Opened,
  type Place,
  type Whereabouts,
} from "../domain";
import { Briefing } from "../features/briefing/Briefing";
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

const DEMO_SOURCE = "Demo account";
const PANEL_WIDTH = 400;
/** Drawing: the panel holds the code, so it is wider; a design has few tiles and fits beside it. */
const DESIGN_PANEL_WIDTH = 600;
/** Below this the panel is a sheet at the bottom and covers nothing on the right. */
const NARROW = "(max-width: 900px)";

export default function App() {
  const backend = useBackend();
  const [snap, setSnap] = useState<Snapshot>(DEMO);
  const [source, setSource] = useState(DEMO_SOURCE);
  const [fromScan, setFromScan] = useState(false);
  const ix = useMemo(() => buildIndex(snap), [snap]);
  const ins = useMemo(() => insightsOf(snap), [snap]);
  const envs = useMemo(() => envChoices(ix), [ix]);
  const [envPick, setEnv] = useState<string | null>(envs.includes("prod") ? "prod" : null);
  // An environment this snapshot no longer offers (after a refresh or another scan) shows them all.
  const env = envPick && envs.includes(envPick) ? envPick : null;
  const nav = useWhereabouts((w) => resolve(ix, ins.flows, w), backend.can.historyKeys);
  const { place, selected, attention } = nav.here;

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [hotStep, setHotStep] = useState<number | null>(null);
  const [hotItem, setHotItem] = useState<string[] | null>(null);
  const [selectedLine, setSelectedLine] = useState<string | null>(null);
  const [iamOnly, setIamOnly] = useState(false);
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

  useEffect(() => setBlastOn(false), [selected]);
  // A line's panel belongs to the view it was opened in.
  const placeKey = JSON.stringify(place);
  // What the pointer lit in a list goes when the list does: a click on an item unmounts it before the pointer leaves.
  useEffect(() => {
    setSelectedLine(null);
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
  const flowHealth = useMemo(() => {
    const m = new Map<string, "alarm" | "warning">();
    for (const f of flows) {
      if (!f.errors_24h) continue;
      m.set(f.id, flowErrors(f, flowSteps(ix, f)).callerSees.length ? "alarm" : "warning");
    }
    return m;
  }, [flows, ix]);

  const model = useMemo(() => canvasModel(ix, { env, flows, expanded, open: kept, iamOnly }), [ix, env, flows, expanded, kept, iamOnly]);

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
  const needs = useMemo(() => (appShown ? attentionOf(ix, ins, fs, { env, app: appShown }) : needsHere), [ix, ins, fs, env, appShown, needsHere]);
  const signals = useMemo(() => tileSignals(model, ix, needsHere.items, snap.changes), [model, ix, needsHere, snap]);

  const lit: Lit | null = useMemo(() => {
    // An item of a list lights what it is about while the pointer is on it, over anything, without moving the diagram.
    if (hotItem?.length) return { ...litBy(model, ix, { nodes: hotItem.flatMap((id) => drawnFor(model, ix, id)) })!, transient: true };
    const placeLit = flow
      ? litBy(model, ix, { flow, steps })
      : place.kind === "app"
        ? litBy(model, ix, { app: place.name })
        : place.kind === "cleanup"
          ? litBy(model, ix, { nodes: unused.flatMap((l) => drawnFor(model, ix, l.node)) })
          : null;
    // A component picked outside what the place lights is lit itself, so it never opens dimmed; closing it relights the place.
    const outside = selected && !(placeLit && drawnFor(model, ix, selected).some((id) => placeLit.tiles.has(id)));
    if (selected && outside) return { ...litBy(model, ix, { node: selected })!, labels: true };
    return placeLit;
  }, [model, ix, flow, steps, place, selected, unused, hotItem]);

  const badges = useMemo(() => (flow ? stepBadges(model, steps) : new Map<string, number[]>()), [model, flow, steps]);
  const hotLine = useMemo(() => (hotStep === null ? null : ([...badges.entries()].find(([, ns]) => ns.includes(hotStep))?.[0] ?? null)), [badges, hotStep]);
  // Lines whose step lands on a component with errors in the flow's logs.
  const errors = useMemo(() => (flow ? flowErrors(flow, steps) : null), [flow, steps]);
  const failing = useMemo(
    () => new Set([...badges.entries()].filter(([, n]) => n.some((x) => errors?.failingSteps.has(x))).map(([id]) => id)),
    [badges, errors],
  );
  const connection = useMemo(() => (selectedLine ? connectionOf(model, ix, selectedLine) : null), [selectedLine, model, ix]);
  const blast = useMemo(() => {
    if (!blastOn || !selected) return null;
    return new Set([...blastRadius(ix, selected)].flatMap((id) => drawnFor(model, ix, id)));
  }, [blastOn, selected, ix, model]);

  // Stable callbacks for the diagram's tiles: hovering must not rebuild every tile.
  const here = useRef(nav.here);
  here.current = nav.here;
  const navGo = nav.go;
  const go = (w: Partial<Whereabouts>) => navGo({ ...here.current, ...w });
  // A flow or Probably not needed opened from What needs attention offers the way back to it.
  const [fromList, setFromList] = useState<{ place: string; origin: Whereabouts } | null>(null);
  const pickPlace = (p: Place) => {
    navGo({ place: p, selected: null, attention: false });
    camera.reframe();
    setFromList(null);
  };
  const openFromList = (p: Place) => {
    // Back to the list exactly as it was: Back in history would reopen whatever was closed since.
    const origin = here.current;
    pickPlace(p);
    setFromList({ place: JSON.stringify(p), origin });
  };

  const select = useCallback((id: string | null) => navGo({ ...here.current, selected: id }), [navGo]);
  // Opening a component from far out brings it and its neighbours close enough to read.
  const read = camera.read;
  const pick = useCallback(
    (id: string | null) => {
      select(id);
      if (id) read(id);
    },
    [select, read],
  );
  const find = (id: string) => {
    navGo({ place: { kind: "overview" }, selected: id, attention: false });
    camera.find(id);
  };
  const openGroup = useCallback((id: string) => setExpanded((e) => new Set([...e, id])), []);

  // Escape closes a line's panel, then the component, then what needs attention, then the flow or app.
  const lineOpen = useRef(selectedLine);
  lineOpen.current = selectedLine;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target;
      if (t instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      // A dialog closes itself on Escape; the place behind it stays.
      if (document.querySelector("dialog[open]")) return;
      if (lineOpen.current) return setSelectedLine(null);
      const back = stepBack(here.current);
      if (back) navGo(back);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navGo]);

  const load = (s: Snapshot, src: string, scanned = false) => {
    setSnap(s);
    camera.reframe();
    setSource(src);
    setFromScan(scanned);
    const e = envChoices(buildIndex(s));
    setEnv(e.includes("prod") ? "prod" : null);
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
        envs={envs}
        env={env}
        onEnv={(e) => {
          setEnv(e);
          // A flow or an app the other environment doesn't have closes, instead of dimming everything.
          const n = selected ? ix.byId.get(selected) : undefined;
          if (!placeIn(ix, ins.flows, place, e)) nav.replace({ place: { kind: "overview" }, selected: null, attention: nav.here.attention });
          else if (n?.env && e && envName(n.env.value) !== e) nav.replace({ ...nav.here, selected: null });
        }}
        attention={actNow}
        attentionOn={panel === "attention"}
        onAttention={() => go({ attention: panel !== "attention", selected: null })}
        exports={<ExportItems snapshot={snap} demo={snap === DEMO} code={exportScope} onCode={() => setExporting(true)} />}
        designing={designing}
      />

      <Rail place={place} flows={flows} flowHealth={flowHealth} apps={apps} appTones={appTones} onPlace={pickPlace} />

      <main className="stage">
        <h1 className="sr-only">{heading}</h1>
        {designing ? (
          <DesignStage
            account={ix}
            apps={appNames}
            env={env}
            selected={selected}
            onSelect={select}
            coveredRight={window.matchMedia(NARROW).matches ? 0 : DESIGN_PANEL_WIDTH}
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
            onPickLine={setSelectedLine}
            framing={camera.framing}
            coveredRight={panel && !window.matchMedia(NARROW).matches ? PANEL_WIDTH : 0}
            onPick={pick}
            onOpenGroup={openGroup}
            onReframe={camera.reframe}
          >
            <Legend iamOnly={iamOnly} onIamOnly={setIamOnly} />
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
              blastCount={blast ? blast.size : null}
              onBlast={() => setBlastOn(!blastOn)}
              onSelect={pick}
              onWhy={(e) => {
                const id = lineFor(model, ix, e);
                if (id) setSelectedLine(id);
              }}
              onClose={() => go({ selected: null, attention: false })}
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
              <button className="sidepanel__back" onClick={() => setSelectedLine(null)} aria-label={`Back to ${selectedNode ? displayName(selectedNode) : backTo}`}>
                ← {selectedNode ? displayName(selectedNode) : backTo}
              </button>
            )}
            <ConnectionPanel
              ix={ix}
              from={connection.line.from}
              to={connection.line.to}
              groupName={(id) => groupOf(model, id)?.label}
              edges={connection.edges}
              flows={connection.flows}
              onNode={pick}
              onFlow={(id) => pickPlace({ kind: "flow", id })}
              onClose={() => setSelectedLine(null)}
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
              onCode={exportScope ? () => setExporting(true) : undefined}
              onFlow={(id) => pickPlace({ kind: "flow", id })}
              onItem={(o) => ("flow" in o ? pickPlace({ kind: "flow", id: o.flow }) : pick(o.node))}
              onHover={setHotItem}
              onAttention={() => go({ attention: true })}
              onClose={() => pickPlace({ kind: "overview" })}
            />
          </div>
        )}
        {panel === "steps" && flow && (
          <div className="sidepanel">
            {fromList?.place === placeKey && (
              <button className="sidepanel__back" onClick={() => navGo(fromList.origin)} aria-label="Back to What needs attention">
                ← What needs attention
              </button>
            )}
            <StepsPanel ix={ix} flow={flow} steps={steps} capacity={caps} hot={hotStep} onHot={setHotStep} onNode={pick} onClose={() => pickPlace({ kind: "overview" })} />
          </div>
        )}
        {panel === "cleanup" && (
          <div className="sidepanel">
            {fromList?.place === placeKey && (
              <button className="sidepanel__back" onClick={() => navGo(fromList.origin)} aria-label="Back to What needs attention">
                ← What needs attention
              </button>
            )}
            <Cleanup ix={ix} items={unused} onDiagram={(id) => model.drawnAs.has(id)} onShow={pick} onClose={() => pickPlace({ kind: "overview" })} />
          </div>
        )}
        {panel === "attention" && (
          <div className="sidepanel">
            <Briefing
              ix={ix}
              attention={needs}
              scope={scope}
              changes={snap.changes}
              onNode={pick}
              onFlow={(id) => openFromList({ kind: "flow", id })}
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
