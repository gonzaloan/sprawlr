import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCamera } from "./useCamera";
import { useWhereabouts } from "./useWhereabouts";
import { useWindowShape } from "./useWindowShape";
import { usePanelFocus } from "./usePanelFocus";
import type { AttentionItem, Snapshot, Target } from "../domain";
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
  mightBreak,
  mightBreakTiles,
  buildIndex,
  displayName,
  nameBeside,
  canvasModel,
  capacityIndex,
  connectionOf,
  drawnFor,
  envChoices,
  firstEnv,
  envName,
  exportScopeOf,
  flowErrors,
  flagsOf,
  flowSteps,
  flowsIn,
  groupOf,
  openingGroup,
  picking,
  drawnInAnother,
  placeOfFound,
  flowItems,
  flowMarks,
  flowsHit,
  goesStraightBack,
  notToldByFlow,
  HOME,
  insightsOf,
  lettingGo,
  lineFor,
  lineSaid,
  litBy,
  ownLight,
  panelFor,
  switchedTo,
  readAgo,
  resolve,
  samePlace,
  startableApps,
  stepBack,
  stopAt,
  neighboursOf,
  partsOf,
  withoutLine,
  stepBadges,
  tileSignals,
  toHash,
  unusedIn,
  type Opened,
  type Place,
  type Step,
  type Way,
  type Whereabouts,
} from "../domain";
import { Briefing } from "../features/briefing/Briefing";
import { Cleanup } from "../features/cleanup/Cleanup";
import { AppPanel } from "../features/apps/AppPanel";
import { CanvasView, type Lit } from "../features/canvas/CanvasView";
import { ConnectionPanel } from "../features/canvas/ConnectionPanel";
import { StepsPanel } from "../features/canvas/StepsPanel";
import { DesignStage } from "../features/design/DesignStage";
import { Details } from "../features/details/Details";
import { ExportDialog } from "../features/export/ExportDialog";
import { ExportItems } from "../features/export/ExportItems";
import { GroupPanel } from "../features/group/GroupPanel";
import { ScanPanel } from "../features/scan/ScanPanel";
import { Rail } from "../features/shell/Rail";
import { TopBar } from "../features/shell/TopBar";
import { BackBar } from "../ui/BackBar";
import { Icon } from "../ui/Icon";

// Says on the first screen that what is drawn is made up.
const DEMO_SOURCE = "Demo account (fictional)";
const PANEL_WIDTH = 400;
/** Drawing: the panel holds the code, so it is wider; a design has few tiles and fits beside it. */
const DESIGN_PANEL_WIDTH = 600;

export default function App() {
  const backend = useBackend();
  const [snap, setSnap] = useState<Snapshot>(DEMO);
  // Where the snapshot comes from, when it is not a scan of ours, which says how old it is instead.
  const [source, setSource] = useState<string | null>(DEMO_SOURCE);
  const [fromScan, setFromScan] = useState(false);
  const ix = useMemo(() => buildIndex(snap), [snap]);
  const ins = useMemo(() => insightsOf(snap), [snap]);
  const envs = useMemo(() => envChoices(ix), [ix]);
  // A short word on what changed on its own: a place another environment lacks closed, a page didn't open.
  const [notice, setNotice] = useState<string | null>(null);
  // Where each environment was left, to come back to it, and where switching to this one landed.
  const leftIn = useRef(new Map<string | null, Step & { view: string }>());
  const landed = useRef<string | null>(null);
  // Every step carries the environment shown, so a reload, a link, Back and Forward keep it.
  const nav = useWhereabouts((w) => resolve(ix, ins.flows, w), firstEnv(envs), backend.can.historyKeys);
  const { place, selected, attention } = nav.here;
  const selectedLine = nav.here.line ?? null;
  // One this snapshot no longer offers (after a refresh or another scan) shows them all; the step keeps
  // its name, so another scan that has it shows it again.
  const env = nav.here.env && envs.includes(nav.here.env) ? nav.here.env : null;
  // The way back from what is open, when it was opened from somewhere else; `found` when Find did.
  const way = nav.ways.at(-1) ?? null;
  const found = way && !way.place && !way.followed ? way : null;

  const [hotStep, setHotStep] = useState<number | null>(null);
  const [hotItem, setHotItem] = useState<string[] | null>(null);
  // The component whose failure is shown: still shown on coming back to it from what it breaks.
  const [blastFor, setBlastFor] = useState<string | null>(null);
  const blastOn = blastFor !== null && blastFor === selected;
  const [exporting, setExporting] = useState(false);

  // Desktop: reopen the last scan instead of the demo.
  useEffect(() => {
    backend
      .lastSnapshot()
      .then((s) => s && load(s, null, true))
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
        setSource(null);
      }),
      backend.onOpenTarget((t) => live.current.openTarget(t)),
    ];
    return () => stops.forEach((p) => p.then((stop) => stop()));
  }, [backend]);

  // A new snapshot on screen: keep the whereabouts to what it has.
  useEffect(() => {
    const k = resolve(ix, ins.flows, nav.here);
    if (toHash(k) !== toHash(nav.here)) nav.replace(k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ix]);

  // Opened anew, a component doesn't show what breaks.
  useEffect(() => {
    if (!nav.wentBack) setBlastFor((id) => (id === selected ? null : id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  useEffect(() => {
    if (!notice) return;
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
  const inFlow = useMemo(() => new Set(flow?.nodes ?? []), [flow]);

  // Connections only IAM allows are drawn for components known from IAM alone; a component's panel says the rest.
  const model = useMemo(() => canvasModel(ix, { env, flows }), [ix, env, flows]);

  // A component opened from a link or Back can be one only another environment draws: all of them are
  // shown. One no environment draws (a role, a security group) opens where you are.
  useEffect(() => {
    const n = selected ? ix.byId.get(selected) : undefined;
    if (n && drawnInAnother(n, env) && !model.drawnAs.has(n.id)) showEnv(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, env, ix, model]);

  // The list of a group's components, open or behind one of them. One this diagram lacks (another
  // environment's, another snapshot's) closes.
  const group = nav.here.group ? groupOf(model, nav.here.group) : undefined;
  useEffect(() => {
    if (nav.here.group && !group) nav.replace({ ...nav.here, group: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.here.group, group]);
  /** What is open on the diagram: a component, or the group whose list is. */
  const open = selected ?? group?.id ?? null;
  const { wide, sheet } = useWindowShape();
  const camera = useCamera({ model, ix, place, steps, selected: open, attention, env, returned: nav.returned });
  const appShown = place.kind === "app" ? place.name : null;
  const unused = useMemo(() => unusedIn(ix, ins), [ix, ins]);
  const needsHere = useMemo(() => attentionOf(ix, ins, fs, { env, app: null }), [ix, ins, fs, env]);
  const toActOn = useMemo(() => actNowOf(needsHere), [needsHere]);
  // A flow is marked as the list marks what it is about, so the two never disagree.
  const flowHealth = useMemo(() => flowMarks(flows, needsHere), [flows, needsHere]);
  const needs = useMemo(() => (appShown ? attentionOf(ix, ins, fs, { env, app: appShown }) : needsHere), [ix, ins, fs, env, appShown, needsHere]);
  const flags = useMemo(() => flagsOf(model, ix, needsHere.items), [model, ix, needsHere]);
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
    const own = ownLight(model, ix, placeLit, open);
    return own ? { ...own, labels: true } : placeLit;
  }, [model, ix, flow, steps, place, open, cleanupLit, hotItem]);

  // Following a flow from component to component: the one before and the one after, without going back to its steps.
  const stop = useMemo(() => (flow && selected && !way?.followed ? stopAt(steps, selected) : null), [flow, steps, selected, way]);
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
  const breaks = useMemo(() => {
    const components = selected ? breaksOnDiagram(model, ix, selected) : [];
    const might = selected ? mightBreak(model, ix, selected) : [];
    return { components, might, ...flowsHit(ix, flows, selected ? [selected, ...components] : [], might) };
  }, [selected, model, ix, flows]);
  const blast = useMemo(() => {
    if (!blastOn || !selected) return null;
    return { stops: breakingTiles(model, ix, selected), might: mightBreakTiles(model, ix, selected) };
  }, [blastOn, selected, ix, model]);

  // Stable callbacks for the diagram's tiles: hovering must not rebuild every tile.
  const now = useRef<Step>(nav);
  now.current = nav;
  const { go: navGo, goBack } = nav;
  // Going anywhere else closes a line's panel, and a group's list.
  const go = (w: Partial<Whereabouts>) => navGo({ ...withoutLine(nav.here), group: undefined, ...w });
  /** The same place in another environment (`null`: every one), on the same step. */
  const showEnv = (e: string | null) => nav.replace({ ...nav.here, env: e });
  // A line's panel is a step of its own: Back closes it, as Escape and its back link do.
  const openLine = useCallback(
    (id: string | null) => (id ? navGo({ ...now.current.here, line: id }) : goBack(withoutLine(now.current.here))),
    [navGo, goBack],
  );
  const { reframe } = camera;
  const pickPlace = useCallback(
    (p: Place, selected: string | null = null) => {
      navGo({ place: p, selected, attention: false }, []);
      reframe();
    },
    [navGo, reframe],
  );
  /** What a panel calls each component: its own app's as the diagram does, another's whole. */
  const calledBy = (id: string | undefined) => nameBeside(model, (id && ix.byId.get(id)?.app?.value) || null);
  /** The app a drawing about to open starts from. */
  const [startWith, setStartWith] = useState<string | null>(null);
  const openApp = useCallback((name: string) => pickPlace({ kind: "app", name }), [pickPlace]);
  // What is opened from a panel (a flow from a list, an app or a component) or by Find carries the way back
  // to what is open now, with the view of the diagram it has. Opened one from another, each goes back in turn.
  const viewsKept = useRef(0);
  const keepView = (): string => {
    const view = `${Date.now()} ${(viewsKept.current += 1)}`;
    camera.keep(view);
    return view;
  };
  const wayBack = (opened: Pick<Way, "place" | "node">, said: string | null): Way => ({ ...opened, origin: nav.here, said, view: keepView() });
  /** This environment, as it is left: switching back to it finds it so. */
  const leaveEnv = () => leftIn.current.set(env, { here: nav.here, ways: nav.ways, view: keepView() });
  const openFrom = (p: Place, node: string | null = null) => {
    navGo({ place: p, selected: node, attention: false }, [...nav.ways, wayBack({ place: p, node }, saidOpen() ?? "Whole account")]);
    reframe();
  };
  /** A flow named in a panel; the one shown closes what is over its steps. */
  const openFlow = (id: string) => {
    const p: Place = { kind: "flow", id };
    if (samePlace(p, place)) go({ selected: null, attention: false });
    else openFrom(p);
  };

  /** Back to where what is open was opened from. */
  const takeBack = useCallback(() => {
    const { ways } = now.current;
    const last = ways.at(-1);
    if (last) goBack(last.origin, ways.slice(0, -1));
  }, [goBack]);
  // In a drawing, picking a component is not a step of history: Back leaves the drawing, Undo undoes edits.
  const { replace } = nav;
  const select = useCallback(
    (id: string | null) => {
      const { here, ways } = now.current;
      if (id === null && goesStraightBack(ways.at(-1), here)) return takeBack();
      const to = picking(here, id);
      if (here.place.kind === "design") replace(to);
      else if (id === null) goBack(to);
      else navGo(to);
    },
    [navGo, goBack, replace, takeBack],
  );
  /** Closes the component open and, when links led to it, every one they were followed from. */
  const letGo = useCallback(() => {
    if (now.current.here.place.kind === "design") return select(null);
    const to = lettingGo(now.current);
    goBack(to.here, to.ways);
  }, [select, goBack]);
  // Opening a component from far out brings it and its neighbours close enough to read.
  const read = camera.read;
  const pick = useCallback(
    (id: string) => {
      select(id);
      read(id);
    },
    [select, read],
  );
  const openGroup = useCallback(
    (id: string) => {
      navGo(openingGroup(now.current.here, id));
      read(id);
    },
    [navGo, read],
  );
  // One of a group's components: its panel goes back to the group's list. The diagram stays as it is.
  const pickInGroup = (id: string) => navGo(picking(nav.here, id, true));
  // Back or Forward landing on another component brings it close too, as opening it did. Closing a
  // line goes Back to the same component: that moves nothing. Neither does one with a view of its own to go back to.
  const lastSelected = useRef(open);
  useEffect(() => {
    const changed = lastSelected.current !== open;
    lastSelected.current = open;
    if (nav.popped && !nav.returned && changed && open) read(open);
  }, [nav.popped, nav.returned, open, read]);
  // A link or a reload with a component open in the whole account: it is brought close too, not left out of view.
  useEffect(() => {
    if (place.kind === "overview" && open) read(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only as the app opens
  }, []);
  const find = (id: string) => {
    // Another environment's resource switches to its own when it is one to switch to (calmer than redrawing
    // them all), to every one otherwise; a role or a security group, never a tile, and one with no
    // environment that isn't drawn here stay, and the panel says so.
    const n = ix.byId.get(id);
    const theirs = n?.env && env && drawnInAnother(n, env) ? envName(n.env.value) : null;
    if (theirs) leaveEnv();
    navGo(
      { place: placeOfFound(place, theirs !== null), selected: id, attention: false, env: theirs ? (envs.includes(theirs) ? theirs : null) : nav.here.env },
      // Found again, it is where it was: the way back stays the one it had.
      id === selected ? undefined : [...nav.ways, wayBack({ place: null, node: id }, saidOpen())],
    );
    camera.find(id);
  };

  /** What is open now, as the way back from what opens over it is labelled. */
  const saidOpen = () =>
    connection
      ? lineSaid(connection, endName)
      : selectedNode ? displayName(selectedNode) : backToOf({ ...opened, selected: true });
  /** An end of a line, as the diagram names it: a component, or the group it is in. */
  const endName = (id: string) => groupOf(model, id)?.label ?? (ix.byId.has(id) ? displayName(ix.byId.get(id)!) : id);

  // A component named in a panel or a list: another environment's is found there, with the way back.
  const openNode = (id: string) => {
    const n = ix.byId.get(id);
    if (n?.env && env && drawnInAnother(n, env)) return find(id);
    // From the list or the place behind, closing it shows that again; from another component, the way back is to it.
    if (id === selected || !(selected || selectedLine)) return pick(id);
    if (way?.followed && way.origin.selected === id && !way.origin.line) return takeBack();
    navGo(picking(nav.here, id), [...nav.ways, { ...wayBack({ place: null, node: id }, saidOpen()), followed: true }]);
    read(id);
  };

  // Escape closes a line's panel, then the component, then what needs attention, then the flow or app.
  // What Escape, a panel's × and its way back all do: close the panel on top, back to where it was opened from.
  const closeTop = useRef(() => {});
  closeTop.current = () => {
    const back = stepBack(nav.here, way);
    if (!back) return;
    if (back === way?.origin) return takeBack();
    // In a drawing, letting go of a component is not a step Back would reopen.
    (place.kind === "design" ? replace : goBack)(back);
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

  const load = (s: Snapshot, src: string | null, scanned = false) => {
    setSnap(s);
    camera.reframe();
    setSource(src);
    setFromScan(scanned);
    // Where the other account was left, and the ways back in it, are gone with it.
    leftIn.current.clear();
    landed.current = null;
    setNotice(null);
    replace({ ...HOME, env: firstEnv(envChoices(buildIndex(s))) }, []);
  };

  // An item opened from the tray popover, waiting for the stored scan to be on screen.
  const [pending, setPending] = useState<Target | null>(null);
  live.current.openTarget = async (t: Target) => {
    if (!live.current.fromScan) {
      const s = await backend.lastSnapshot().catch(() => null);
      if (!s) return;
      load(s, null, true);
    }
    setPending(t);
  };
  useEffect(() => {
    if (!pending || !fromScan) return;
    setPending(null);
    if (pending.type === "flow") pickPlace({ kind: "flow", id: pending.id });
    else if (pending.type === "cleanup") pickPlace({ kind: "cleanup" });
    // The tray counts the whole account: every environment is shown, so the list is the same.
    else if (pending.type === "attention") go({ place: { kind: "overview" }, attention: true, selected: null, env: null });
    else find(pending.id);
    // Runs once the stored scan (and its index) is on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, fromScan, ix]);

  const appSummary = appShown ? apps.find((a) => a.name === appShown) : undefined;
  /** Opens a component's app, when it isn't the one shown and has something in this environment to show. */
  const appOf = (id: string) => {
    const name = ix.byId.get(id)?.app?.value;
    return name && name !== appShown && apps.some((a) => a.name === name) ? () => openFrom({ kind: "app", name }) : undefined;
  };
  // One that only another environment draws opens as its step in the list does.
  const goToStop = (id: string) => (drawnFor(model, ix, id).length ? pick(id) : openNode(id));
  const appParts = useMemo(() => (appShown ? partsOf(ix, appShown, env, flags) : []), [ix, appShown, env, flags]);
  const designing = place.kind === "design";
  const opened: Opened = {
    designing,
    line: !!connection,
    selected: !!selected && ix.byId.has(selected),
    group: group?.label ?? null,
    attention,
    flow: flow?.name ?? null,
    cleanup: place.kind === "cleanup",
    app: appSummary?.name ?? null,
  };
  const panel = panelFor(opened);
  usePanelFocus(panel ? `${panel}:${placeKey}:${open ?? ""}:${selectedLine ?? ""}` : null, nav.wentBack);
  // A line opened while a component is open goes back to that component; otherwise to the place.
  const selectedNode = selected ? ix.byId.get(selected) : undefined;
  // What goes straight back says where.
  const backTo = way && goesStraightBack(way, nav.here) ? way.said : backToOf(opened);
  // Find showed another environment on its own: it says so while what it found is open, with the way back.
  const foundEnv = found && selectedNode?.env ? envName(selectedNode.env.value) : null;
  const leftEnv = found?.origin.env && found.origin.env !== env && foundEnv !== found.origin.env ? found.origin.env : null;
  // A component drawn with others as one tile: its panel says so.
  const foldedIn = selected ? groupOf(model, model.drawnAs.get(selected) ?? "") : undefined;
  // The demo's account doesn't exist: nothing of it opens in AWS.
  const onAws = backend.can.openInAws && snap !== DEMO ? (url: string) => void backend.openInAws(url).catch((e) => setNotice(String(e))) : undefined;
  const exportScope = exportScopeOf(place);
  const empty = model.roots.length === 0;
  const openItem = (open: AttentionItem["open"]) => ("flow" in open ? openFrom({ kind: "flow", id: open.flow }, open.node) : openNode(open.node));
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
        source={source ?? `Scanned ${readAgo(snap.taken_at, new Date())}`}
        sourceTitle={source ? undefined : `Scanned on ${new Date(snap.taken_at).toLocaleString()}`}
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
          if (e === env) return;
          if (found && (found.origin.env ?? null) === e) return takeBack();
          leaveEnv();
          const left = leftIn.current.get(e);
          const moved = landed.current !== toHash({ ...nav.here, env: undefined });
          const to = switchedTo(ix, ins.flows, nav.here, e, left?.here, moved);
          landed.current = toHash({ ...to.here, env: undefined });
          setNotice(to.closed ? `${to.closed} isn't in ${e}.` : null);
          const asLeft = left && to.here === left.here ? left : undefined;
          replace({ ...to.here, env: e }, asLeft?.ways, asLeft?.view);
        }}
        attention={actNow}
        attentionOn={panel === "attention"}
        onAttention={() => (panel === "attention" ? closeTop.current() : go({ attention: true, selected: null }))}
        exports={<ExportItems snapshot={snap} demo={snap === DEMO} code={exportScope} onCode={() => setExporting(true)} />}
        designing={designing}
      />

      {/* While drawing, the account's flows and apps step aside, as the top bar's tools do. */}
      <Rail place={place} flows={designing ? [] : flows} flowHealth={flowHealth} apps={designing ? [] : apps} appTones={appTones} onPlace={pickPlace} env={env} unused={designing ? 0 : unused.length} />

      <main className="stage">
        <h1 className="sr-only">{heading}</h1>
        {/* What to act on now, said over the account as it opens: each part opens what it is about. */}
        {!notice && !leftEnv && !designing && place.kind === "overview" && !open && !attention && toActOn && (
          <p className="notice notice--now small" role="status">
            <strong>
              <Icon name="alert" /> Act now
            </strong>{" "}
            <button className="linkish" onClick={() => openItem(toActOn.open)}>
              {actNowText(toActOn)}
            </button>
          </p>
        )}
        {(notice || leftEnv) && (
          <p className="notice small" role="status">
            {notice ?? (
              <>
                {displayName(selectedNode!)} is in {foundEnv}: {env ? `${env} is shown` : "every environment is shown"}.{" "}
                <button className="linkish" onClick={takeBack}>
                  Back to {leftEnv}
                </button>
              </>
            )}
          </p>
        )}
        {designing ? (
          <DesignStage
            account={ix}
            apps={appNames}
            env={env}
            startWith={startWith}
            onBegun={() => setStartWith(null)}
            selected={selected}
            onSelect={select}
            coveredRight={sheet ? 0 : wide ? DESIGN_PANEL_WIDTH : PANEL_WIDTH}
            coveredBottom={sheet}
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
            inFlow={inFlow}
            hotLine={hotLine}
            selected={open}
            blast={blast}
            failing={failing}
            selectedLine={selectedLine}
            signals={signals}
            onPickLine={openLine}
            framing={camera.framing}
            keeper={camera.keeper}
            coveredRight={panel && !sheet ? PANEL_WIDTH : 0}
            coveredBottom={panel ? sheet : 0}
            onPick={pick}
            onLetGo={letGo}
            onOpenGroup={openGroup}
            onOpenApp={openApp}
            onFit={camera.whole}
            legend
          />
        )}

        {panel === "details" && selected && (
          <div className="sidepanel">
            {backTo && (
              <BackBar to={backTo} onBack={() => select(null)}>
                {stop && (
                  <span className="backbar__steps">
                    <span className="muted small">{stop.step === null ? "Start" : `Step ${stop.step} of ${stop.of}`}</span>
                    {([["before", "Previous", stop.before], ["after", "Next", stop.after]] as const).map(([icon, which, id]) => (
                      <button key={icon} className="iconbtn" disabled={!id} onClick={() => goToStop(id!)} aria-label={`${which} in the steps${id ? `: ${endName(id)}` : ""}`} title={id ? `${which}: ${endName(id)}` : undefined}>
                        <Icon name={icon} />
                      </button>
                    ))}
                  </span>
                )}
              </BackBar>
            )}
            <Details
              key={selected}
              ix={ix}
              called={calledBy(selected)}
              id={selected}
              findings={fs}
              group={foldedIn && foldedIn.id !== nav.here.group ? { label: foldedIn.label, onOpen: () => openGroup(foldedIn.id) } : undefined}
              onAws={onAws}
              onReadErrors={fromScan && backend.can.readErrors ? backend.readComponentErrors : undefined}
              drawn={drawnFor(model, ix, selected).length > 0}
              env={env}
              onShowAll={drawnInAnother(ix.byId.get(selected)!, env) ? () => showEnv(null) : undefined}
              dependedOn={breaks.components.length + breaks.might.length + breaks.stops.length + breaks.mightStop.length + breaks.partly.length > 0}
              insights={needsHere.items.filter((x) => x.nodes.includes(selected))}
              breaks={blastOn ? breaks : null}
              onBlast={() => {
                setBlastFor(blastOn ? null : selected);
                // What breaks is framed with it, so its ring isn't off screen.
                const ids = [...breakingTiles(model, ix, selected), ...mightBreakTiles(model, ix, selected)];
                if (!blastOn && ids.length) camera.show([...drawnFor(model, ix, selected), ...ids]);
              }}
              onSelect={openNode}
              whyOf={(e) => {
                const id = lineFor(model, ix, e);
                return id ? () => openLine(id) : null;
              }}
              // × closes the panel on top, as Escape does: a list it was opened from comes back.
              // Behind several followed one from another, it closes them all.
              onClose={backTo && !way?.followed ? undefined : letGo}
              capacity={caps.get(selected)}
              lifecycle={ins.lifecycle.find((l) => l.node === selected)}
              flows={ins.flows.filter((f) => f.nodes.includes(selected))}
              onFlow={openFlow}
              onApp={appOf(selected)}
            />
          </div>
        )}
        {panel === "group" && group && (
          <div className="sidepanel">
            {backTo && <BackBar to={backTo} onBack={() => select(null)} />}
            <GroupPanel key={group.id} ix={ix} called={calledBy(group.members[0].id)} group={group} inFlow={inFlow} flags={flags} onOpen={pickInGroup} onClose={backTo ? undefined : letGo} />
          </div>
        )}
        {panel === "connection" && connection && (
          <div className="sidepanel">
            {(selectedNode || backTo) && <BackBar to={selectedNode ? displayName(selectedNode) : backTo!} onBack={() => openLine(null)} />}
            <ConnectionPanel
              key={connection.line.id}
              ix={ix}
              connection={connection}
              env={env}
              groupName={(id) => groupOf(model, id)?.label}
              shownFlow={place.kind === "flow" ? place.id : undefined}
              onNode={openNode}
              onFlow={openFlow}
              onClose={selectedNode || backTo ? undefined : () => openLine(null)}
            />
          </div>
        )}
        {panel === "app" && appSummary && (
          <div className="sidepanel">
            {way && <BackBar to={way.said ?? "Whole account"} onBack={() => closeTop.current()} />}
            <AppPanel
              key={appSummary.name}
              app={appSummary}
              parts={appParts}
              neighbours={neighboursOf(ix, appParts, nameBeside(model, appSummary.name))}
              flags={flags}
              called={nameBeside(model, appSummary.name)}
              onNode={openNode}
              env={env}
              flows={flows.filter((f) => f.nodes.some((id) => ix.byId.get(id)?.app?.value === appSummary.name))}
              flowHealth={flowHealth}
              attention={needs}
              onFlow={openFlow}
              onItem={openItem}
              onHover={setHotItem}
              onDesign={
                startableApps(ix, [appSummary.name], env).length > 0
                  ? () => {
                      setStartWith(appSummary.name);
                      pickPlace({ kind: "design" });
                    }
                  : undefined
              }
              onClose={way ? undefined : () => closeTop.current()}
            />
          </div>
        )}
        {panel === "steps" && flow && (
          <div className="sidepanel">
            {way && <BackBar to={way.said ?? "Whole account"} onBack={() => closeTop.current()} />}
            <StepsPanel
              key={flow.id}
              ix={ix}
              called={calledBy(flow.entry)}
              flow={flow}
              env={env}
              steps={steps}
              capacity={caps}
              hot={hotStep}
              onHot={setHotStep}
              onNode={openNode}
              flows={ins.flows}
              also={flowItems(flow, needsHere).filter(notToldByFlow)}
              onClose={way ? undefined : () => closeTop.current()}
            />
          </div>
        )}
        {panel === "cleanup" && (
          <div className="sidepanel">
            <Cleanup ix={ix} items={unused} onShow={openNode} onClose={() => closeTop.current()} />
          </div>
        )}
        {panel === "attention" && (
          <div className="sidepanel">
            <Briefing
              ix={ix}
              attention={needs}
              scope={scope}
              measured={snap.status?.level !== "not_measured"}
              changes={snap.changes}
              onNode={openNode}
              onFlow={(id, node) => openFrom({ kind: "flow", id }, node)}
              onClose={() => closeTop.current()}
              onHover={setHotItem}
            />
          </div>
        )}
      </main>

      {exporting && exportScope && <ExportDialog scope={exportScope} snapshot={snap} demo={snap === DEMO} onClose={() => setExporting(false)} />}
    </div>
  );
}
