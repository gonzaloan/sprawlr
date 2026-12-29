//! The account in one line: the level the tray icon shows, the headline under it, and the few
//! items worth opening. Computed with the snapshot so the tray, the popover and the briefing
//! never disagree (ADR 0004).

use crate::analysis::{display_name, Finding, Severity};
use crate::insights::{Insights, Priority};
use crate::{ArchGraph, Health, NodeId};
use serde::{Deserialize, Serialize};

/// How many items the tray shows.
pub const TOP: usize = 3;
/// After this long without a read, a level is no longer shown as current.
pub const STALE_AFTER_HOURS: i64 = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Level {
    ActNow,
    PlanForIt,
    AllClear,
    /// Nothing measured (a scan with telemetry off): "All clear" would be a guess.
    NotMeasured,
}

impl Level {
    pub fn label(self) -> &'static str {
        match self {
            Level::ActNow => "Act now",
            Level::PlanForIt => "Plan for it",
            Level::AllClear => "All clear",
            Level::NotMeasured => "Health not read",
        }
    }
}

/// Where opening an item leads in the full app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "id", rename_all = "snake_case")]
pub enum Target {
    Flow(String),
    Node(NodeId),
    /// The "Probably not needed" list.
    Cleanup,
    /// "What needs attention", for the whole account: every item the tray counts.
    Attention,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StatusItem {
    /// Stable across refreshes: `{kind}:{first node}`, and for a metric, which one.
    pub key: String,
    pub priority: Priority,
    pub title: String,
    pub open: Target,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Counts {
    pub act_now: usize,
    pub plan_for_it: usize,
    pub good_to_know: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FlowErrors {
    pub flow: String,
    pub name: String,
    pub errors: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Cleanup {
    pub resources: usize,
    /// USD a month, list price, unrounded.
    pub monthly_cost: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AccountStatus {
    pub level: Level,
    pub headline: String,
    pub account: Option<String>,
    pub counts: Counts,
    /// Every item in briefing order; the tray shows the first [`TOP`].
    pub items: Vec<StatusItem>,
    pub flows_with_errors: Vec<FlowErrors>,
    pub cleanup: Cleanup,
    /// After this many hours a status is no longer shown as current ([`is_stale`]); carried
    /// so the UI applies the same rule without its own copy.
    #[serde(default = "stale_after")]
    pub stale_after_hours: i64,
}

fn stale_after() -> i64 {
    STALE_AFTER_HOURS
}

impl AccountStatus {
    pub fn top(&self) -> &[StatusItem] {
        &self.items[..self.items.len().min(TOP)]
    }

    /// One line for a menu: "Act now: 2 to act on now, 3 to plan for".
    pub fn line(&self) -> String {
        format!("{}: {}", self.level.label(), self.headline)
    }

    /// One sentence for a tooltip: "Act now. 2 to act on now, 3 to plan for".
    pub fn sentence(&self) -> String {
        format!("{}. {}", self.level.label(), self.headline)
    }
}

/// Something a person would want to hear about between looks at the app.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Notice {
    pub title: String,
    /// Item titles only: notifications can show on a lock screen (no messages, no ARNs).
    pub body: String,
    pub open: Target,
    /// Items behind it, so the caller can avoid repeating itself.
    pub keys: Vec<String>,
}

fn key(kind: &str, first: Option<&NodeId>) -> String {
    format!("{kind}:{}", first.map(|n| n.0.as_str()).unwrap_or(""))
}

/// Findings that only repeat what an insight about the same component already explains.
const SIGNALS: [&str; 2] = ["alarm", "metric_alert"];

fn priority_of(s: Severity) -> Priority {
    match s {
        Severity::High => Priority::High,
        Severity::Medium => Priority::Medium,
        Severity::Low => Priority::Low,
    }
}

/// The status of a graph: the same items "What needs attention" lists for the whole account, its
/// insights and then its findings, in the same order.
pub fn of(g: &ArchGraph, insights: &Insights, findings: &[Finding]) -> AccountStatus {
    // Every insight names a flow or a resource; one that named neither would open nothing.
    let mut items: Vec<StatusItem> = insights
        .insights
        .iter()
        .filter_map(|x| {
            // What limits a component is said, with what to do, in its own panel; the rest that names a flow, in the flow's.
            let open = match (&x.flow, x.nodes.first()) {
                (Some(f), n) if x.kind != "bottleneck" || n.is_none() => Target::Flow(f.clone()),
                (_, Some(n)) => Target::Node(n.clone()),
                (_, None) => return None,
            };
            Some(StatusItem { key: key(&x.kind, x.nodes.first()), priority: x.priority, title: x.title.clone(), open })
        })
        .collect();

    // An alarm or a metric is explained by an insight on the same component at least as urgent.
    let explained = |f: &Finding| {
        SIGNALS.contains(&f.rule.as_str())
            && insights.insights.iter().any(|x| x.priority <= priority_of(f.severity) && x.nodes.contains(&f.node))
    };
    for f in findings.iter().filter(|f| !explained(f)) {
        let Some(n) = g.node(&f.node) else { continue };
        let title =
            if f.rule == "alarm" { format!("Alarm firing on {}", display_name(n)) } else { format!("{}: {}", display_name(n), f.title) };
        items.push(StatusItem { key: f.key(), priority: priority_of(f.severity), title, open: Target::Node(f.node.clone()) });
    }
    items.sort_by_key(|i| i.priority); // stable: briefing order within a priority

    let count = |p: Priority| items.iter().filter(|i| i.priority == p).count();
    let counts = Counts { act_now: count(Priority::High), plan_for_it: count(Priority::Medium), good_to_know: count(Priority::Low) };
    let measured = g
        .nodes()
        .any(|n| n.health != Health::Unknown || n.attrs.get("metrics").is_some_and(|m| m.as_array().is_some_and(|a| !a.is_empty())));
    let (level, headline) = match (counts.act_now, counts.plan_for_it) {
        (h, 0) if h > 0 => (Level::ActNow, format!("{h} to act on now")),
        (h, m) if h > 0 => (Level::ActNow, format!("{h} to act on now, {m} to plan for")),
        // "Nothing urgent" would be a guess, too.
        (_, m) if !measured && m > 0 => (Level::NotMeasured, format!("{m} to plan for")),
        _ if !measured => (Level::NotMeasured, "Scan with alarms, metrics and traces on to see errors and load".to_string()),
        (_, m) if m > 0 => (Level::PlanForIt, format!("Nothing urgent, {m} to plan for")),
        _ => (Level::AllClear, "Nothing needs attention".to_string()),
    };

    let mut flows_with_errors: Vec<FlowErrors> = insights
        .flows
        .iter()
        // At least one error a day: a flow charged a sliver of a shared component's errors has none.
        .filter(|f| f.has_errors())
        .map(|f| FlowErrors { flow: f.id.clone(), name: f.name.clone(), errors: f.errors_24h })
        .collect();
    flows_with_errors.sort_by(|a, b| b.errors.total_cmp(&a.errors).then(a.name.cmp(&b.name)));

    AccountStatus {
        level,
        headline,
        account: g.nodes().find_map(|n| n.account.clone()),
        counts,
        items,
        flows_with_errors,
        cleanup: Cleanup {
            resources: insights.lifecycle.len(),
            monthly_cost: insights.lifecycle.iter().filter_map(|l| l.monthly_cost).sum(),
        },
        stale_after_hours: STALE_AFTER_HOURS,
    }
}

/// What changed for the worse between two reads, worth one notification: the level moving
/// into "act now", or new "act now" items. Items present in both never notify.
pub fn news(before: &AccountStatus, after: &AccountStatus) -> Option<Notice> {
    let urgent = |s: &AccountStatus| -> Vec<StatusItem> { s.items.iter().filter(|i| i.priority == Priority::High).cloned().collect() };
    let was: Vec<String> = urgent(before).into_iter().map(|i| i.key).collect();
    let new: Vec<StatusItem> = urgent(after).into_iter().filter(|i| !was.contains(&i.key)).collect();
    let entered = after.level == Level::ActNow && before.level != Level::ActNow;
    if new.is_empty() && !entered {
        return None;
    }
    let lead = new.first().cloned().or_else(|| urgent(after).into_iter().next())?;
    let more = new.len().saturating_sub(1);
    Some(Notice {
        title: "sprawlr: Act now".into(),
        body: if more > 0 { format!("{} and {more} more", lead.title) } else { lead.title.clone() },
        open: lead.open.clone(),
        keys: if new.is_empty() { vec![lead.key] } else { new.into_iter().map(|i| i.key).collect() },
    })
}

/// Whether a status read at `taken_at` is too old to show as current at `now`.
pub fn is_stale(taken_at: chrono::DateTime<chrono::Utc>, now: chrono::DateTime<chrono::Utc>) -> bool {
    now - taken_at > chrono::Duration::hours(STALE_AFTER_HOURS)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::demo_graph;
    use crate::infer::infer;

    fn demo() -> crate::Snapshot {
        let mut g = demo_graph();
        infer(&mut g);
        g.snapshot()
    }

    fn status_with(items: Vec<(Priority, &str)>, measured: bool) -> AccountStatus {
        let mut s = demo().status.unwrap();
        s.items = items
            .into_iter()
            .map(|(p, k)| StatusItem { key: k.into(), priority: p, title: format!("Item {k}"), open: Target::Node(NodeId(k.into())) })
            .collect();
        s.level = if s.items.iter().any(|i| i.priority == Priority::High) {
            Level::ActNow
        } else if measured {
            Level::AllClear
        } else {
            Level::NotMeasured
        };
        s
    }

    #[test]
    fn what_reaches_its_limit_opens_its_own_panel_and_errors_the_flow_they_are_in() {
        let snap = demo();
        let opens = |kind: &str| {
            let on_a_flow = snap.insights.insights.iter().find(|x| x.kind == kind && x.flow.is_some()).unwrap();
            let items = snap.status.as_ref().unwrap().items.iter();
            (items.clone().find(|i| i.title == on_a_flow.title).unwrap().open.clone(), on_a_flow.clone())
        };
        let (open, limit) = opens("bottleneck");
        assert_eq!(open, Target::Node(limit.nodes[0].clone()));
        let (open, errors) = opens("error_origin");
        assert_eq!(open, Target::Flow(errors.flow.unwrap()));
    }

    #[test]
    fn demo_reads_act_now_with_the_briefing_items_in_order() {
        let snap = demo();
        let s = snap.status.clone().expect("status computed with the snapshot");
        assert_eq!(s.level, Level::ActNow);
        // What checkout's callers see, what fails in its background, and three findings of how it is set up
        // (a role that can do anything, a secret in plain text, dev reaching prod); the limits are to plan for.
        assert_eq!(s.headline, "5 to act on now, 6 to plan for");
        let top: Vec<&str> = s.top().iter().map(|i| i.title.as_str()).collect();
        assert_eq!(
            top,
            [
                "Errors start at checkout-api",
                "In the background, errors start at InvoiceProcessor",
                "ci-deploy-2023: Role with full access to everything"
            ]
        );
        let checkout = snap.insights.flows.iter().find(|f| f.name == "Web requests to checkout").unwrap();
        assert_eq!(s.top()[0].open, Target::Flow(checkout.id.clone()), "opens the flow it happens in");
        assert_eq!(s.account.as_deref(), Some("111122223333"));
    }

    #[test]
    fn demo_flows_with_errors_and_cleanup() {
        let s = demo().status.unwrap();
        let flows: Vec<(&str, f64)> = s.flows_with_errors.iter().map(|f| (f.name.as_str(), f.errors.round())).collect();
        // MonthlyClose runs once a day through InvoiceProcessor, whose errors come in with checkout;
        // checkout's are 26 in the background and 12 its caller sees (checkout-api's 7 among them).
        assert_eq!(flows, [("Web requests to checkout", 38.0)]);
        assert_eq!(s.cleanup.resources, 5);
        assert!((s.cleanup.monthly_cost - 36.50).abs() < 0.01, "{}", s.cleanup.monthly_cost);
    }

    #[test]
    fn levels_follow_priorities_and_measurement() {
        let mut g = demo_graph();
        infer(&mut g);
        let mut ins = crate::insights::analyze(&g);
        ins.insights.retain(|x| x.priority != Priority::High);
        let s = of(&g, &ins, &[]);
        assert_eq!(s.level, Level::PlanForIt);
        assert!(s.headline.starts_with("Nothing urgent, "), "{}", s.headline);

        ins.insights.retain(|x| x.priority == Priority::Low);
        assert_eq!(of(&g, &ins, &[]).level, Level::AllClear);
        assert_eq!(of(&g, &ins, &[]).headline, "Nothing needs attention");

        for n in g.nodes_mut() {
            n.health = Health::Unknown;
            n.attrs.as_object_mut().map(|a| a.remove("metrics"));
        }
        assert_eq!(of(&g, &ins, &[]).level, Level::NotMeasured);
        // What is known from the configuration is still to plan for; whether anything is urgent isn't known.
        let secret = finding("search-indexer", "secret_rotation", Severity::Medium, &g);
        let s = of(&g, &ins, &[secret]);
        assert_eq!((s.level, s.headline.as_str()), (Level::NotMeasured, "1 to plan for"));
        assert_eq!(s.line(), "Health not read: 1 to plan for");
    }

    fn finding(name: &str, rule: &str, severity: Severity, g: &ArchGraph) -> Finding {
        let node = g.nodes().find(|n| n.name == name).map(|n| n.id.clone()).unwrap_or_else(|| panic!("no {name}"));
        Finding { node, rule: rule.into(), severity, title: "Alarm firing".into(), detail: String::new() }
    }

    fn insight(kind: &str, priority: Priority, node: &NodeId) -> crate::insights::Insight {
        let mut x = demo().insights.insights[0].clone();
        (x.kind, x.priority, x.flow, x.nodes) = (kind.into(), priority, None, vec![node.clone()]);
        x
    }

    #[test]
    fn an_alarm_is_explained_only_by_something_as_urgent() {
        let mut g = demo_graph();
        infer(&mut g);
        let alarm = finding("search-indexer", "alarm", Severity::High, &g);
        let mut ins = crate::insights::analyze(&g);
        ins.insights = vec![insight("bottleneck", Priority::Low, &alarm.node)];
        let s = of(&g, &ins, std::slice::from_ref(&alarm));
        assert_eq!((s.level, s.items[0].title.as_str()), (Level::ActNow, "Alarm firing on search-indexer"));
        ins.insights = vec![insight("error_origin", Priority::High, &alarm.node)];
        assert_eq!(of(&g, &ins, &[alarm]).counts.act_now, 1, "said once");
    }

    #[test]
    fn an_alarm_outside_every_insight_is_act_now_unless_it_is_known_not_to_be_production() {
        let alarm_on = |env: Option<&str>| {
            let mut g = demo_graph();
            infer(&mut g);
            let id = g.nodes().find(|n| n.name == "search-indexer").map(|n| n.id.clone()).expect("demo has search-indexer");
            let n = g.node_mut(&id).unwrap();
            n.health = Health::Alarm;
            n.env = env.and_then(|e| {
                n.env.clone().map(|known| crate::Inferred {
                    value: if e == "dev" { crate::Environment::Dev } else { crate::Environment::Prod },
                    ..known
                })
            });
            let s = of(&g, &crate::insights::analyze(&g), &crate::analysis::findings(&g, chrono::Utc::now()));
            s.items.into_iter().find(|i| i.key == format!("alarm:{}", id.0)).expect("the alarm is an item").priority
        };
        assert_eq!(alarm_on(Some("prod")), Priority::High);
        // An account with no environments: nothing says it isn't production.
        assert_eq!(alarm_on(None), Priority::High);
        assert_eq!(alarm_on(Some("dev")), Priority::Medium);
        // An alarm already explained by an act-now item adds nothing.
        let s0 = demo().status.unwrap();
        assert!(!s0.items.iter().any(|i| i.key.starts_with("alarm:") && i.title.contains("InvoiceProcessor")), "{:?}", s0.items);
    }

    #[test]
    fn old_snapshots_without_status_still_load_and_get_the_same_status() {
        let fresh = demo();
        let mut v = serde_json::to_value(&fresh).unwrap();
        v.as_object_mut().unwrap().remove("status");
        let old: crate::Snapshot = serde_json::from_value(v.clone()).unwrap();
        assert!(old.status.is_none());
        assert_eq!(old.status_or_compute(), fresh.status.clone().unwrap());
        // Older still: no insights either. Never "all clear" by omission.
        v.as_object_mut().unwrap().remove("insights");
        let older: crate::Snapshot = serde_json::from_value(v).unwrap();
        assert_eq!(older.status_or_compute().level, Level::ActNow);
    }

    #[test]
    fn news_only_for_what_got_worse() {
        let calm = status_with(vec![(Priority::Medium, "m")], true);
        let one = status_with(vec![(Priority::High, "a"), (Priority::Medium, "m")], true);
        let two = status_with(vec![(Priority::High, "a"), (Priority::High, "b")], true);
        let n = news(&calm, &one).expect("entering act now");
        assert_eq!(n.body, "Item a");
        assert_eq!(n.keys, ["a"]);
        assert!(news(&one, &one).is_none(), "same items, no news");
        let n = news(&one, &two).expect("a new act-now item");
        assert_eq!((n.body.as_str(), n.keys.clone()), ("Item b", vec!["b".to_string()]));
        let both = news(&calm, &two).unwrap();
        assert_eq!(both.body, "Item a and 1 more");
        assert!(news(&two, &calm).is_none(), "getting better never notifies");
    }

    #[test]
    fn staleness() {
        let t = chrono::Utc::now();
        assert!(!is_stale(t, t + chrono::Duration::hours(23)));
        assert!(is_stale(t, t + chrono::Duration::hours(25)));
    }
}
