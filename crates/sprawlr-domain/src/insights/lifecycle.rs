//! Lifecycle: idle, orphaned and zombie resources, with what they cost.

use super::signals::peak;
use super::{LifeState, Lifecycle};
use crate::{ArchGraph, EdgeKind, Layer, Node, NodeId, NodeKind};
use serde_json::Value;
use std::collections::BTreeSet;

/// List price per month in us-east-1 for resources that cost money just by existing.
fn fixed_monthly_cost(n: &Node) -> Option<f64> {
    match &n.kind {
        NodeKind::NatGateway => Some(32.85),
        NodeKind::LoadBalancer => Some(16.43),
        NodeKind::Secret => Some(0.40),
        NodeKind::KmsKey => Some(1.00),
        NodeKind::Other(t) if t == "AWS::EC2::EIP" => Some(3.65),
        _ => None,
    }
}

/// AWS makes it in every region and it can't be deleted: unused is how it usually is.
fn comes_with_the_account(n: &Node) -> bool {
    n.kind == NodeKind::EventBus && n.name == "default"
}

/// How much went through a component, over the longest window the scan read: a weekly job is quiet most days.
struct Activity {
    total: f64,
    /// Days read, when they are more than the last one.
    days: Option<i64>,
}

fn activity(n: &Node) -> Option<Activity> {
    if let Some(a) = n.attrs.get("activity") {
        if let (Some(days), Some(total)) = (a.get("days").and_then(Value::as_i64), a.get("total").and_then(Value::as_f64)) {
            return Some(Activity { total, days: Some(days) });
        }
    }
    let text = |m: &Value, key: &str| m.get(key).and_then(Value::as_str).map(String::from);
    let sums: Vec<f64> = n
        .attrs
        .get("metrics")
        .and_then(Value::as_array)?
        .iter()
        .filter(|m| text(m, "stat").as_deref() == Some("Sum"))
        .filter(|m| !matches!(text(m, "key").as_deref(), Some("errors" | "errors_5xx" | "throttles" | "failed" | "write_throttles")))
        .map(|m| m.get("values").and_then(Value::as_array).map(|v| v.iter().filter_map(Value::as_f64).sum()).unwrap_or(0.0))
        .collect();
    (!sums.is_empty()).then(|| Activity { total: sums.iter().sum(), days: None })
}

/// Under this, a CPU does little more than run its own system.
const RESTING_CPU: f64 = 10.0;

/// What a component's gauges say of whether it works, where nothing counts what goes through it: a
/// database's open connections, else a CPU. `Ok` when it does, else what shows it doesn't.
fn at_rest(n: &Node) -> Result<(), Option<String>> {
    match (peak(n, "connections"), peak(n, "cpu")) {
        (Some(open), _) if open > 0.0 => Ok(()),
        (Some(_), _) => Err(Some("none open to it in the last 24 hours".into())),
        (_, Some(cpu)) if cpu >= RESTING_CPU => Ok(()),
        (_, Some(cpu)) => Err(Some(format!("its CPU peaked at {cpu:.0}%"))),
        _ => Err(None),
    }
}

/// What an alarm tells, or a queue gives what it could not get handled: quiet is how it should be.
fn waits_for_trouble(g: &ArchGraph) -> BTreeSet<&NodeId> {
    let told = g.nodes().filter(|n| n.attrs.get("told_by_alarms").and_then(Value::as_array).is_some_and(|a| !a.is_empty())).map(|n| &n.id);
    let dead_letters = g.edges().filter(|(_, _, e)| e.is_redrive()).map(|(_, to, _)| &to.id);
    told.chain(dead_letters).collect()
}

pub fn lifecycle(g: &ArchGraph) -> Vec<Lifecycle> {
    let mut touched: BTreeSet<&NodeId> = BTreeSet::new();
    for (f, t, e) in g.edges() {
        if e.kind != EdgeKind::NetworkReachable {
            touched.insert(&f.id);
            touched.insert(&t.id);
        }
    }
    let referenced_sgs: BTreeSet<String> = g
        .nodes()
        .flat_map(|n| n.attrs.get("security_groups").and_then(|v| v.as_array()).cloned().unwrap_or_default())
        .filter_map(|v| v.as_str().map(String::from))
        .collect();
    let waiting = waits_for_trouble(g);

    let mut out = Vec::new();
    for n in g.nodes().filter(|n| !comes_with_the_account(n) && !waiting.contains(&n.id)) {
        let cost = fixed_monthly_cost(n);
        let activity = activity(n);
        // Busy, it is in use, even by something the scan doesn't see.
        if activity.as_ref().is_some_and(|a| a.total > 0.0) {
            continue;
        }

        let orphan_reason = match &n.kind {
            NodeKind::SecurityGroup if n.name != "default" && !referenced_sgs.contains(&n.id.0) && !touched.contains(&n.id) => {
                Some("Not used by any resource.".to_string())
            }
            NodeKind::Other(t) if t == "AWS::EC2::EIP" && n.attrs.get("associated") == Some(&Value::Bool(false)) => {
                Some("Not attached to anything.".to_string())
            }
            NodeKind::NatGateway => None, // judged by traffic below
            NodeKind::IamRole => {
                match (n.attrs.get("last_used_days").and_then(|v| v.as_i64()), n.attrs.get("created_days").and_then(|v| v.as_i64())) {
                    (Some(d), _) if d > 90 => Some(format!("Not used in {d} days.")),
                    (None, Some(c)) if c > 90 && n.attrs.get("policies").is_some() => Some(format!("Never used, created {c} days ago.")),
                    _ => None,
                }
            }
            k if !matches!(k.clone().layer(), Layer::Scope | Layer::Network | Layer::External | Layer::Identity)
                && !touched.contains(&n.id)
                && activity.is_none() =>
            {
                match at_rest(n) {
                    Ok(()) => None,
                    Err(shown) => {
                        Some(format!("No connections seen, in or out{}.", shown.map(|s| format!(", and {s}")).unwrap_or_default()))
                    }
                }
            }
            _ => None,
        };

        let (state, reason) = if let Some(a) = activity {
            let state = if cost.is_some() { LifeState::Zombie } else { LifeState::Idle };
            let said = match a.days {
                Some(days) => format!("No activity in the last {days} days."),
                None => "No activity in the last 24 hours. Check a longer window before removing it.".to_string(),
            };
            (state, said)
        } else if let Some(r) = orphan_reason {
            (if cost.is_some() { LifeState::Zombie } else { LifeState::Orphaned }, r)
        } else {
            continue;
        };
        out.push(Lifecycle { node: n.id.clone(), state, reason, monthly_cost: cost });
    }
    out.sort_by(|a, b| b.monthly_cost.unwrap_or(0.0).total_cmp(&a.monthly_cost.unwrap_or(0.0)).then(a.node.cmp(&b.node)));
    out
}
