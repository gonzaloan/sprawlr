//! Recommendations that need flow or capacity context.

use super::capacity::{fmt_x, scale_advice};
use super::signals::{attr_f64, is_buffer, is_prod, is_store, latency_ms};
use super::{Capacity, Flow, Insight, Priority, ACT_NOW_HEADROOM, LEAST_ERRORS};
use crate::analysis::{display_name, kind_label};
use crate::{ArchGraph, EdgeKind, Layer, NodeId, NodeKind};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

pub fn insights(g: &ArchGraph, flows: &[Flow], capacity: &[Capacity]) -> Vec<Insight> {
    let mut out = Vec::new();
    let name = |id: &NodeId| g.node(id).map(display_name).unwrap_or_else(|| id.0.clone());

    // Bottleneck: what saturates first if traffic grows, in the account and in each flow (the one
    // its panel names), with the same priority wherever it is said. Red is for what is close to its
    // limit; anything further is to plan for.
    let priority_at = |h: f64| match h {
        h if h < ACT_NOW_HEADROOM => Priority::High,
        h if h < 3.0 => Priority::Medium,
        _ => Priority::Low,
    };
    let limited = |c: &&Capacity| c.headroom.is_finite() && g.node(&c.node).is_some_and(is_prod);
    let mut said: BTreeSet<NodeId> = BTreeSet::new();
    if let Some(c) = capacity.iter().find(limited) {
        said.insert(c.node.clone());
        out.push(Insight {
            kind: "bottleneck".into(),
            priority: priority_at(c.headroom),
            title: format!("{} saturates first", name(&c.node)),
            detail: format!(
                "{}; it reaches its limit at {} today's traffic. Everything that depends on it slows down or fails with it.",
                c.basis,
                fmt_x(c.headroom)
            ),
            action: Some(scale_advice(g.node(&c.node))),
            nodes: vec![c.node.clone()],
            flow: None,
        });
    }
    for f in flows {
        let Some(c) = capacity.iter().filter(limited).find(|c| f.nodes.contains(&c.node)) else { continue };
        if c.headroom >= 3.0 || !said.insert(c.node.clone()) {
            continue;
        }
        out.push(Insight {
            kind: "bottleneck".into(),
            priority: priority_at(c.headroom),
            title: format!("{} saturates first", name(&c.node)),
            detail: format!(
                "In “{}”, {}; it reaches its limit at {} today's traffic. The flow slows down or fails with it.",
                f.name,
                c.basis,
                fmt_x(c.headroom)
            ),
            action: Some(scale_advice(g.node(&c.node))),
            nodes: vec![c.node.clone()],
            flow: Some(f.id.clone()),
        });
    }

    // Shared dependency: one resource many flows rely on.
    let mut used_by: BTreeMap<&NodeId, Vec<&Flow>> = BTreeMap::new();
    for f in flows {
        for id in &f.nodes {
            if id != &f.entry {
                used_by.entry(id).or_default().push(f);
            }
        }
    }
    for (id, fs) in &used_by {
        let Some(n) = g.node(id) else { continue };
        if fs.len() >= 2 && (is_store(&n.kind) || is_buffer(&n.kind)) {
            let single_az = n.attrs.get("multi_az") == Some(&Value::Bool(false));
            out.push(Insight {
                kind: "shared_dependency".into(),
                // Being shared is how most accounts are built: worth planning for only in a single zone.
                priority: if is_prod(n) && single_az { Priority::Medium } else { Priority::Low },
                title: format!("{} is on {} flows", name(id), fs.len()),
                detail: format!(
                    "{} sits on the path of {}. A slowdown or outage there is felt by all of them{}.",
                    kind_label(&n.kind),
                    fs.iter().map(|f| f.name.as_str()).collect::<Vec<_>>().join(", "),
                    if single_az { ", and it runs in a single availability zone" } else { "" }
                ),
                action: Some("Give it alarms on latency and errors, and check the flows degrade gracefully when it is slow.".into()),
                nodes: vec![(*id).clone()],
                flow: None,
            });
        }
    }

    // Where errors start, in each flow: among the components that answer its caller (what the caller
    // sees) and, apart, among those working in the background. Compute and data resources first:
    // load balancer and API 5xx are symptoms of what sits behind them, so they only count if
    // nothing else errs; on the caller's path they are lit with the origin they come from.
    // Keyed by where and whether a caller sees them: one component can fail a caller in one flow and
    // the background in another, and the two are said apart.
    let mut error_origins: BTreeMap<(NodeId, bool), Origin> = BTreeMap::new();
    for f in flows {
        // The errors charged to this flow: a component's shared with other flows count in its share.
        let charged = |id: &NodeId| f.errors_at.iter().find(|e| &e.node == id).map_or(0.0, |e| e.count);
        for caller in [true, false] {
            let erring: Vec<&NodeId> = f.nodes.iter().filter(|id| charged(id) > 0.0 && f.answers_caller(id) == caller).collect();
            let origin = erring
                .iter()
                .filter(|id| g.node(id).is_some_and(|n| n.layer() != Layer::Edge))
                .max_by(|a, b| charged(a).total_cmp(&charged(b)))
                .or(erring.first());
            if let Some(origin) = origin {
                let o = error_origins.entry(((*origin).clone(), caller)).or_default();
                o.flows.push(f.name.clone());
                o.caller = caller;
                // Each flow is charged its share: together, all of them.
                o.count += charged(origin);
                if caller {
                    o.symptoms.extend(erring.iter().filter(|id| **id != *origin).map(|id| (*id).clone()));
                    // One failure shows at each component on the caller's path: they see the most any saw.
                    if let Some(at) = erring.iter().max_by(|a, b| charged(a).total_cmp(&charged(b))) {
                        o.seen += charged(at);
                        if o.seen_at.is_none() {
                            o.seen_at = Some((*at).clone());
                        }
                    }
                }
            }
        }
        // Long synchronous chain behind a timeout.
        if f.sync_depth >= 4 {
            out.push(Insight {
                kind: "long_sync_chain".into(),
                priority: Priority::Medium,
                title: format!("“{}” waits on {} synchronous hops", f.name, f.sync_depth),
                detail: "Every hop adds latency and a way to fail before the caller gets an answer.".into(),
                action: Some("Move work that the caller does not need to wait for behind a queue.".into()),
                nodes: vec![f.entry.clone()],
                flow: Some(f.id.clone()),
            });
        }
        if let (Some(lat), Some(slow)) = (f.sync_latency_ms, &f.slowest) {
            let share = g.node(slow).and_then(latency_ms).unwrap_or(0.0) / lat;
            if (0.5..1.0).contains(&share) && f.sync_depth >= 2 {
                out.push(Insight {
                    kind: "slow_hop".into(),
                    priority: Priority::Low,
                    title: format!("{} is most of the wait in “{}”", name(slow), f.name),
                    detail: format!("{:.0}% of the {:.0} ms p95 the caller waits.", share * 100.0, lat),
                    action: None,
                    nodes: vec![slow.clone()],
                    flow: Some(f.id.clone()),
                });
            }
        }
    }

    for ((origin, _), o) in &error_origins {
        let names = &o.flows;
        let n = g.node(origin).unwrap();
        // A load balancer's or an API's 5xx are returned by what it routes to: they don't start there.
        let edge = n.layer() == Layer::Edge;
        let behind = if edge { " (returned by what it routes to)" } else { "" };
        let logs = crate::logs::of(n);
        let common = logs.as_ref().and_then(|l| Some((l.patterns.first()?.clone(), l.total)));
        out.push(Insight {
            kind: "error_origin".into(),
            priority: Priority::High,
            title: if o.caller && edge {
                format!("Errors come back through {}", name(origin))
            } else if o.caller {
                format!("Errors start at {}", name(origin))
            } else {
                format!("In the background, errors start at {}", name(origin))
            },
            detail: format!(
                "{}.{}",
                if o.caller {
                    let at = if edge {
                        format!("are returned by what {} routes to", name(origin))
                    } else {
                        format!("start at {}", name(origin))
                    };
                    said_to_callers(o, names, &name, &at)
                } else {
                    said_in_background(o, names, behind)
                },
                match &common {
                    Some((p, total)) if *total > 0.0 =>
                        format!(" Most common in {}'s logs: “{}” ({:.0} of {:.0} error lines).", name(origin), p.message, p.count, total),
                    _ => String::new(),
                }
            ),
            action: Some(match &common {
                // The numbers are in the detail already: the action only says where to start.
                Some((_, total)) if o.caller && *total > 0.0 => "Start with that message in its logs.".into(),
                Some((p, total)) if *total > 0.0 && p.count / total >= 0.5 => {
                    format!("Start with that message: it is {:.0}% of the error lines.", 100.0 * p.count / total)
                }
                Some(_) => "Its logs show several different errors; start with the most frequent.".into(),
                None => {
                    "Open its logs for the last hours and look at the most common error message (scan with error logs on to see them here)."
                        .into()
                }
            }),
            nodes: std::iter::once(origin.clone()).chain(o.symptoms.iter().cloned()).collect(),
            flow: flows.iter().find(|f| f.name == names[0]).map(|f| f.id.clone()),
        });
    }

    // Queue rules (only for queues that carry a flow).
    let in_flows: BTreeSet<&NodeId> = flows.iter().flat_map(|f| f.nodes.iter()).collect();
    for n in g.nodes().filter(|n| n.kind == NodeKind::SqsQueue && in_flows.contains(&n.id)) {
        let is_dlq = g.edges().any(|(_, t, e)| t.id == n.id && e.evidence.iter().any(|v| v.detail.as_deref() == Some("dead-letter queue")));
        if is_dlq {
            continue;
        }
        if n.attrs.get("dead_letter_queue").is_none_or(Value::is_null) {
            out.push(Insight {
                kind: "missing_dlq".into(),
                priority: Priority::Medium,
                title: format!("{} has no dead-letter queue", name(&n.id)),
                detail: "Messages that keep failing are retried until they expire and then disappear without a trace.".into(),
                action: Some("Add a redrive policy to a dead-letter queue and alarm on its depth.".into()),
                nodes: vec![n.id.clone()],
                flow: None,
            });
        }
        // AWS guidance: visibility timeout ≥ 6 × the consumer function's timeout.
        let vis = attr_f64(n, "visibility_timeout_s");
        for (c, _, _) in g.edges().filter(|(_, t, e)| t.id == n.id && e.kind == EdgeKind::Reads) {
            if let (Some(v), Some(t)) = (vis, attr_f64(c, "timeout_s")) {
                if c.kind == NodeKind::LambdaFunction && v < 6.0 * t {
                    out.push(Insight {
                        kind: "visibility_timeout".into(),
                        priority: Priority::Medium,
                        title: format!("{} can be processed twice", name(&n.id)),
                        detail: format!(
                            "Its visibility timeout is {v:.0} s but {} may run for {t:.0} s. AWS recommends at least six times the function timeout ({:.0} s).",
                            name(&c.id),
                            6.0 * t
                        ),
                        action: Some(format!("Raise the visibility timeout to {:.0} s or more.", 6.0 * t)),
                        nodes: vec![n.id.clone(), c.id.clone()],
                        flow: None,
                    });
                }
            }
        }
    }

    // Where errors start comes first at its priority, what callers see before the background, then
    // what reaches its limit first.
    let rank = |x: &Insight| match x.kind.as_str() {
        "error_origin" if x.title.starts_with("Errors start") => 0,
        "error_origin" => 1,
        "bottleneck" => 2,
        _ => 3,
    };
    out.sort_by(|a, b| a.priority.cmp(&b.priority).then(rank(a).cmp(&rank(b))).then(a.title.cmp(&b.title)));
    out
}

/// Where a flow's errors start, for the insight that says so.
#[derive(Default)]
struct Origin {
    /// The flows they are charged to.
    flows: Vec<String>,
    /// Some reach a caller (they start on the path that answers it).
    caller: bool,
    /// The components on that path they show at too (a load balancer's 5xx).
    symptoms: BTreeSet<NodeId>,
    /// Errors a day charged here.
    count: f64,
    /// Errors a day the caller sees, and the component they see them at (the most any on the path saw).
    seen: f64,
    seen_at: Option<NodeId>,
}

/// "Callers of “checkout” see 12 errors a day, through checkout-alb's 5xx; 7 start at checkout-api,
/// and sprawlr sees no cause for the other 5": the numbers the flow's panel gives. The component is
/// named, not "here": the same words show in the panel of every component they are about. `at`
/// says where they come from: "start at checkout-api", "are returned by what checkout-alb routes to".
fn said_to_callers(o: &Origin, flows: &[String], name: &dyn Fn(&NodeId) -> String, at: &str) -> String {
    let through = o
        .seen_at
        .as_ref()
        .filter(|_| o.seen >= o.count + LEAST_ERRORS)
        .map(|at| format!(", through {}'s 5xx", name(at)))
        .unwrap_or_default();
    let rest = o.seen - o.count;
    format!(
        "Callers of {} see {:.0} errors a day{through}; {:.0} {at}{}",
        quoted(flows),
        o.seen.max(o.count),
        o.count,
        if rest >= LEAST_ERRORS { format!(", and sprawlr sees no cause for the other {rest:.0}") } else { String::new() }
    )
}

/// "26 errors a day in the background of “checkout”, where nobody waits for them".
fn said_in_background(o: &Origin, flows: &[String], behind: &str) -> String {
    format!("{:.0} errors a day{behind} in the background of {}, where nobody waits for them", o.count, quoted(flows))
}

fn quoted(flows: &[String]) -> String {
    flows.iter().map(|x| format!("“{x}”")).collect::<Vec<_>>().join(" and ")
}
