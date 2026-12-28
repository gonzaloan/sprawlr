//! Flows: from each entry point, the path requests and events take, split into stages at
//! every asynchronous hop.

use super::signals::{began, errors, latency_ms, measures_errors, real, runs};
use super::{Flow, FlowError, Hop, Mode, NodeErrors, Trigger, LEAST_ERRORS};
use crate::analysis::display_name;
use crate::{ArchGraph, EdgeKind, EvidenceKind, Layer, Node, NodeId, NodeKind};
use std::collections::{BTreeSet, HashMap, VecDeque};

fn top_errors(g: &ArchGraph, nodes: &[NodeId], keep: usize) -> Vec<FlowError> {
    let mut all: Vec<FlowError> = nodes
        .iter()
        .filter_map(|id| Some((id, crate::logs::of(g.node(id)?)?)))
        .flat_map(|(id, l)| {
            l.patterns.into_iter().map(move |p| FlowError { node: id.clone(), message: p.message, count: p.count, last_seen: p.last_seen })
        })
        .collect();
    all.sort_by(|a, b| b.count.total_cmp(&a.count).then(a.message.cmp(&b.message)));
    all.truncate(keep);
    all
}

type Adj<'a> = HashMap<&'a NodeId, Vec<(&'a Node, &'a crate::Edge)>>;

/// Next hops from `n` in the direction requests and events travel, with whether the hop is
/// only known from IAM. `iam_only` holds compute resources for which IAM is all the evidence
/// there is (an EC2 worker whose code we cannot see): their permitted edges are followed.
fn next_hops<'a>(out: &Adj<'a>, inc: &Adj<'a>, iam_only: &BTreeSet<&NodeId>, n: &'a Node) -> Vec<(&'a Node, EdgeKind, Mode, bool)> {
    let mut v = Vec::new();
    if n.kind == NodeKind::ExternalEndpoint {
        return v;
    }
    let usable = |e: &crate::Edge, who: &NodeId| real(e) || (iam_only.contains(who) && e.has(EvidenceKind::Permitted));
    if n.kind.is_store() {
        // Stores end flows, except for the events they emit.
        for (t, e) in out.get(&n.id).into_iter().flatten() {
            if real(e) && matches!(e.kind, EdgeKind::Invokes | EdgeKind::Publishes) {
                v.push((*t, e.kind, Mode::Async, false));
            }
        }
        for (c, e) in inc.get(&n.id).into_iter().flatten() {
            if e.kind == EdgeKind::Reads && e.from_stream() {
                v.push((*c, EdgeKind::Reads, Mode::Async, false));
            }
        }
        return v;
    }
    for (t, e) in out.get(&n.id).into_iter().flatten() {
        if !usable(e, &n.id) {
            continue;
        }
        let inferred = !real(e);
        if e.evidence.iter().any(|v| v.detail.as_deref() == Some("dead-letter queue")) {
            continue; // the failure path, not the flow
        }
        match e.kind {
            // A consumer reading a queue is fed by it, not calling it; same for a stream consumer.
            EdgeKind::Reads if t.kind.is_buffer() => {}
            EdgeKind::Reads if e.from_stream() => {}
            EdgeKind::RoutesTo | EdgeKind::Invokes | EdgeKind::Reads | EdgeKind::Writes => v.push((*t, e.kind, Mode::Sync, inferred)),
            EdgeKind::Publishes => {
                v.push((*t, e.kind, if t.kind.is_buffer() || n.kind.is_buffer() { Mode::Async } else { Mode::Sync }, inferred))
            }
            _ => {}
        }
    }
    if n.kind.is_buffer() {
        // Consumers of a queue, topic or bus.
        for (c, e) in inc.get(&n.id).into_iter().flatten() {
            if usable(e, &c.id) && matches!(e.kind, EdgeKind::Reads | EdgeKind::Subscribes) {
                v.push((*c, e.kind, Mode::Async, !real(e)));
            }
        }
    }
    v
}

/// Everything requests reach from a component by routing alone, however many hops away.
fn routed_from<'a>(from: &Node, out: &Adj<'a>) -> BTreeSet<&'a NodeId> {
    let mut reached = BTreeSet::new();
    let mut next = vec![&from.id];
    while let Some(id) = next.pop() {
        for (t, e) in out.get(id).into_iter().flatten() {
            if e.kind == EdgeKind::RoutesTo && real(e) && reached.insert(&t.id) {
                next.push(&t.id);
            }
        }
    }
    reached
}

pub fn flows(g: &ArchGraph) -> Vec<Flow> {
    let mut out: Adj = HashMap::new();
    let mut inc: Adj = HashMap::new();
    for (f, t, e) in g.edges() {
        out.entry(&f.id).or_default().push((t, e));
        inc.entry(&t.id).or_default().push((f, e));
    }
    // Compute resources whose every runtime connection comes from IAM alone.
    let iam_only: BTreeSet<&NodeId> = g
        .nodes()
        .filter(|n| matches!(n.layer(), Layer::Compute))
        .filter(|n| {
            let runtime: Vec<_> = out
                .get(&n.id)
                .into_iter()
                .flatten()
                .filter(|(_, e)| e.kind.is_runtime_dependency() && e.kind != EdgeKind::UsesSecret && e.kind != EdgeKind::EncryptedWith)
                .collect();
            !runtime.is_empty() && runtime.iter().all(|(_, e)| !real(e))
        })
        .map(|n| &n.id)
        .collect();

    // Entry points. What another front door routes to is part of its flow, even with a public address of its own.
    let mut entries: Vec<(&Node, Trigger)> = Vec::new();
    let front_doors: Vec<&Node> =
        g.edges().filter(|(f, _, e)| f.kind == NodeKind::Internet && e.kind == EdgeKind::RoutesTo && real(e)).map(|(_, t, _)| t).collect();
    let behind: Vec<(&Node, BTreeSet<&NodeId>)> = front_doors.iter().map(|d| (*d, routed_from(d, &out))).collect();
    for (door, reached) in &behind {
        // Two that route to each other are one flow, from the first of them.
        let behind_another =
            behind.iter().any(|(d, routed)| d.id != door.id && routed.contains(&door.id) && !(reached.contains(&d.id) && door.id < d.id));
        if !behind_another {
            entries.push((door, Trigger::Internet));
        }
    }
    for n in g.nodes() {
        let starts_work = matches!(n.layer(), Layer::Compute) || n.kind == NodeKind::StateMachine;
        if !starts_work || entries.iter().any(|(e, _)| e.id == n.id) {
            continue;
        }
        let called = inc
            .get(&n.id)
            .into_iter()
            .flatten()
            .any(|(src, e)| real(e) && e.kind.is_runtime_dependency() && src.kind != NodeKind::ExternalEndpoint);
        let consumer =
            out.get(&n.id).into_iter().flatten().any(|(t, e)| {
                matches!(e.kind, EdgeKind::Subscribes) || (e.kind == EdgeKind::Reads && (t.kind.is_buffer() || e.from_stream()))
            });
        let does_work =
            out.get(&n.id).into_iter().flatten().any(|(_, e)| (real(e) || iam_only.contains(&n.id)) && e.kind.is_runtime_dependency());
        if !called && !consumer && does_work {
            entries.push((n, Trigger::SelfStarted));
        }
    }
    // Stores that emit events and are not written by anything we can see: uploads, imports.
    for n in g.nodes().filter(|n| n.kind.is_store()) {
        let emits = out.get(&n.id).into_iter().flatten().any(|(_, e)| real(e) && matches!(e.kind, EdgeKind::Invokes | EdgeKind::Publishes))
            || inc.get(&n.id).into_iter().flatten().any(|(_, e)| e.kind == EdgeKind::Reads && e.from_stream());
        let written = inc.get(&n.id).into_iter().flatten().any(|(_, e)| real(e) && e.kind == EdgeKind::Writes);
        if emits && !written {
            entries.push((n, Trigger::Event));
        }
    }

    let mut flows = Vec::new();
    for (entry, trigger) in entries {
        // BFS; stage grows at async hops.
        let mut order: Vec<NodeId> = vec![entry.id.clone()];
        let mut stage_of: HashMap<NodeId, usize> = HashMap::from([(entry.id.clone(), 0)]);
        let mut hops = Vec::new();
        let mut seen_hops: BTreeSet<(NodeId, NodeId)> = BTreeSet::new();
        let mut q = VecDeque::from([entry]);
        while let Some(n) = q.pop_front() {
            let stage = stage_of[&n.id];
            let mut next = next_hops(&out, &inc, &iam_only, n);
            // Reads before writes: the usual order of work inside one step.
            next.sort_by_key(|(_, k, m, _)| (*m == Mode::Async, !matches!(k, EdgeKind::Reads)));
            for (t, kind, mode, inferred) in next {
                // Back to the entry only to read the file that started it all.
                let back = t.id == entry.id && !(trigger == Trigger::Event && kind == EdgeKind::Reads);
                if back || !seen_hops.insert((n.id.clone(), t.id.clone())) {
                    continue;
                }
                let s = stage + usize::from(mode == Mode::Async);
                hops.push(Hop { from: n.id.clone(), to: t.id.clone(), kind, mode, stage: s, inferred });
                if !stage_of.contains_key(&t.id) && order.len() < 60 {
                    stage_of.insert(t.id.clone(), s);
                    order.push(t.id.clone());
                    q.push_back(t);
                }
            }
        }
        if hops.is_empty() {
            continue;
        }

        // Longest synchronous chain from the entry, and its latency.
        let (sync_depth, sync_latency, slowest) = sync_chain(g, entry, &hops);
        let app = entry.app.as_ref().map(|a| a.value.clone());
        let env = entry.env.as_ref().map(|e| crate::analysis::env_name(&e.value));
        let name = flow_name(entry, trigger, app.as_deref(), env.as_deref());
        // Executions: the first resource of the synchronous part that counts them
        // (CloudFront has no metric here; the load balancer behind it does).
        // Measured at the start; an upload is counted by the queue or function it feeds.
        let runs_at = |st: usize| order.iter().filter(|id| stage_of.get(*id) == Some(&st)).filter_map(|id| g.node(id)).find_map(runs);
        let runs_24h = runs_at(0).or_else(|| if trigger == Trigger::Event { runs_at(1) } else { None });
        flows.push(Flow {
            id: format!("flow:{}", entry.id.0),
            name,
            app,
            env,
            trigger,
            entry: entry.id.clone(),
            stages: hops.iter().map(|h| h.stage).max().unwrap_or(0) + 1,
            runs_24h,
            // Counted once every flow is known: a component several flows share charges each its share.
            errors_24h: 0.0,
            errors_within_h: None,
            errors_at: Vec::new(),
            unmeasured: order.iter().filter(|id| g.node(id).is_some_and(|n| runs_code(n) && !measures_errors(n))).cloned().collect(),
            top_errors: top_errors(g, &order, 5),
            sync_depth,
            sync_latency_ms: sync_latency,
            slowest,
            nodes: order,
            hops,
        });
    }
    tell_apart(g, &mut flows);
    apportion_errors(g, &mut flows);
    flows.sort_by(|a, b| b.runs_24h.unwrap_or(0.0).total_cmp(&a.runs_24h.unwrap_or(0.0)).then(a.name.cmp(&b.name)));
    flows
}

/// An app two CDNs serve has two flows, and its name says neither: each is named by where it starts.
fn tell_apart(g: &ArchGraph, flows: &mut [Flow]) {
    let mut named: HashMap<String, usize> = HashMap::new();
    for f in flows.iter() {
        *named.entry(f.name.clone()).or_default() += 1;
    }
    for f in flows.iter_mut().filter(|f| named[&f.name] > 1) {
        if let Some(entry) = g.node(&f.entry) {
            f.name = flow_name(entry, f.trigger, None, f.env.as_deref());
        }
    }
}

/// A function, a container service or an instance: what does a flow's work, and so can fail it.
fn runs_code(n: &Node) -> bool {
    matches!(n.kind, NodeKind::LambdaFunction | NodeKind::EcsService | NodeKind::Ec2Instance)
}

/// A component several flows go through has one count of errors: each flow is charged the share
/// its runs make up, so a flow that runs once a day isn't charged the errors of one that runs 43k
/// times. When a flow's runs aren't known, nothing can be split and each keeps the whole count.
fn apportion_errors(g: &ArchGraph, flows: &mut [Flow]) {
    let mut through: HashMap<NodeId, Vec<usize>> = HashMap::new();
    for (i, f) in flows.iter().enumerate() {
        for n in &f.nodes {
            through.entry(n.clone()).or_default().push(i);
        }
    }
    let share = |i: usize, n: &NodeId| -> f64 {
        let sharing = &through[n];
        let runs: Option<Vec<f64>> = sharing.iter().map(|&j| flows[j].runs_24h).collect();
        match (sharing.len(), runs) {
            (2.., Some(runs)) if runs.iter().sum::<f64>() > 0.0 => flows[i].runs_24h.unwrap_or(0.0) / runs.iter().sum::<f64>(),
            _ => 1.0,
        }
    };
    let shares: Vec<HashMap<NodeId, f64>> =
        (0..flows.len()).map(|i| flows[i].nodes.iter().map(|n| (n.clone(), share(i, n))).collect()).collect();
    for (f, shares) in flows.iter_mut().zip(shares) {
        f.errors_at = f
            .nodes
            .iter()
            .filter_map(|id| g.node(id).map(|n| NodeErrors { node: id.clone(), count: errors(n) * shares[id] }))
            .filter(|e| e.count >= LEAST_ERRORS)
            .collect();
        // The caller's path counts once: a failure there shows at each component it crosses.
        let sync = f.errors_at.iter().filter(|e| f.on_entry_path(&e.node)).map(|e| e.count).fold(0.0, f64::max);
        let background: f64 = f.errors_at.iter().filter(|e| !f.on_entry_path(&e.node)).map(|e| e.count).sum();
        f.errors_24h = sync + background;
        // Said of all that the count adds up, or not at all: log lines say how many, not since when.
        let worst = f.errors_at.iter().filter(|e| f.on_entry_path(&e.node)).max_by(|a, b| a.count.total_cmp(&b.count));
        let counted = worst.into_iter().chain(f.errors_at.iter().filter(|e| !f.on_entry_path(&e.node)));
        let hours = |e: &NodeErrors| g.node(&e.node).and_then(began).map(|(hours, _)| hours);
        f.errors_within_h = counted.map(hours).collect::<Option<Vec<_>>>().and_then(|h| h.into_iter().max());
        for e in &mut f.top_errors {
            e.count *= shares.get(&e.node).copied().unwrap_or(1.0);
        }
        f.top_errors.retain(|e| e.count >= LEAST_ERRORS);
    }
}

/// Depth of the synchronous part, end-to-end latency the caller sees, and the compute
/// resource that spends most of it. Load balancers and APIs measure the whole chain behind
/// them, so they give the end-to-end number but are never "the slow hop" themselves.
fn sync_chain(g: &ArchGraph, entry: &Node, hops: &[Hop]) -> (usize, Option<f64>, Option<NodeId>) {
    let sync: Vec<&Hop> = hops.iter().filter(|h| h.mode == Mode::Sync && h.stage == 0).collect();
    let mut depth: HashMap<&NodeId, usize> = HashMap::from([(&entry.id, 0)]);
    let mut order = vec![&entry.id];
    let mut i = 0;
    while i < order.len() {
        let n = order[i];
        for h in sync.iter().filter(|h| &h.from == n) {
            if !depth.contains_key(&h.to) {
                depth.insert(&h.to, depth[n] + 1);
                order.push(&h.to);
            }
        }
        i += 1;
    }
    let max_depth = depth.values().copied().max().unwrap_or(0);
    let nodes: Vec<&Node> = order.iter().filter_map(|id| g.node(id)).collect();
    let end_to_end = nodes.iter().find(|n| n.layer() == Layer::Edge).and_then(|n| latency_ms(n));
    let slowest =
        nodes.iter().filter(|n| n.layer() == Layer::Compute).filter_map(|n| Some((*n, latency_ms(n)?))).max_by(|a, b| a.1.total_cmp(&b.1));
    let latency = end_to_end.or(slowest.map(|(_, l)| l));
    (max_depth, latency, slowest.map(|(n, _)| n.id.clone()))
}

/// What starts it and where it goes: the app when there is one, else the component it starts at.
fn flow_name(entry: &Node, trigger: Trigger, app: Option<&str>, env: Option<&str>) -> String {
    let who = app.map(String::from).unwrap_or_else(|| display_name(entry));
    let name = match (trigger, &entry.kind) {
        (Trigger::Internet, NodeKind::ApiGateway) => format!("API calls to {who}"),
        (Trigger::Internet, _) => format!("Web requests to {who}"),
        // Long-running services with no visible caller: something outside the scan calls them.
        (Trigger::SelfStarted, NodeKind::EcsService | NodeKind::Ec2Instance) => format!("Work done by {}", display_name(entry)),
        (Trigger::Event, NodeKind::S3Bucket) => format!("Files uploaded to {}", display_name(entry)),
        (Trigger::Event, _) => format!("Changes to {}", display_name(entry)),
        (Trigger::SelfStarted, _) => format!("{} runs", display_name(entry)),
    };
    match env.filter(|e| *e != "prod") {
        Some(e) => format!("{name} ({e})"),
        None => name,
    }
}
