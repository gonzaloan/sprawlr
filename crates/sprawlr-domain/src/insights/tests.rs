use super::*;
use crate::analysis::display_name;
use crate::fixtures::demo_graph;
use crate::infer::infer;
use crate::{Evidence, EvidenceKind, Node, NodeKind};
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};

fn demo() -> (ArchGraph, Insights) {
    let mut g = demo_graph();
    infer(&mut g);
    let i = analyze(&g);
    (g, i)
}

fn named(g: &ArchGraph, id: &NodeId) -> String {
    g.node(id).map(display_name).unwrap()
}

#[test]
fn checkout_flow_crosses_async_stages_to_stripe() {
    let (g, i) = demo();
    let f = i.flows.iter().find(|f| f.name == "Web requests to checkout").expect("checkout flow");
    let names: Vec<String> = f.nodes.iter().map(|n| named(&g, n)).collect();
    assert_eq!(names[0], "checkout-cdn");
    for expected in ["checkout-api", "checkout-orders-db", "checkout-order-events", "InvoiceProcessor", "api.stripe.com", "search-indexer"]
    {
        assert!(names.contains(&expected.to_string()), "{expected} missing from {names:?}");
    }
    assert!(f.stages >= 3, "api → queue → consumer → bus → indexer: {}", f.stages);
    assert!(f.hops.iter().any(|h| h.mode == Mode::Async));
    assert!(!names.contains(&"checkout/prod/db-credentials".to_string()), "secrets are not steps of a flow");
}

#[test]
fn scheduled_job_is_its_own_flow_and_consumers_are_not_entries() {
    let (g, i) = demo();
    let entries: Vec<String> = i.flows.iter().map(|f| named(&g, &f.entry)).collect();
    assert!(entries.contains(&"MonthlyClose".to_string()), "{entries:?}");
    assert!(!entries.contains(&"InvoiceProcessor".to_string()), "a queue consumer is not an entry point");
    assert!(!entries.contains(&"search-indexer".to_string()), "a bus subscriber is not an entry point");
}

#[test]
fn orders_db_is_the_first_bottleneck() {
    let (g, i) = demo();
    let first = &i.capacity[0];
    assert_eq!(named(&g, &first.node), "checkout-orders-db");
    assert!(first.headroom < 1.5, "{}", first.headroom);
    assert!(i.insights.iter().any(|x| x.kind == "bottleneck" && x.title == "checkout-orders-db reaches its limit first"));
}

#[test]
fn flow_rules_fire_on_demo() {
    let (_, i) = demo();
    let kinds: BTreeSet<&str> = i.insights.iter().map(|x| x.kind.as_str()).collect();
    for k in ["bottleneck", "error_origin", "missing_dlq", "visibility_timeout"] {
        assert!(kinds.contains(k), "missing {k}: {kinds:?}");
    }
}

#[test]
fn the_event_bus_every_account_has_is_not_something_to_remove() {
    let mut g = ArchGraph::new();
    for name in ["default", "orders"] {
        g.upsert_node(Node::new(format!("arn:aws:events:us-east-1:111122223333:event-bus/{name}").as_str(), NodeKind::EventBus, name));
    }
    let unused: Vec<String> = lifecycle(&g).into_iter().map(|l| l.node.0).collect();
    assert_eq!(unused, ["arn:aws:events:us-east-1:111122223333:event-bus/orders"]);
}

/// What a fortnight of telemetry says of a component: how much went through it.
fn quiet(id: &str, kind: NodeKind, total: f64) -> Node {
    let mut n = Node::new(id, kind, id);
    n.attrs = json!({"activity": {"days": 14, "total": total}});
    n
}

#[test]
fn what_waits_for_something_to_go_wrong_is_not_unused_for_being_quiet() {
    let mut g = ArchGraph::new();
    let mut alerts = quiet("alerts", NodeKind::SnsTopic, 0.0);
    alerts.attrs["told_by_alarms"] = json!(["api-5xx"]);
    g.upsert_node(alerts);
    for id in ["orders", "orders-dlq", "forgotten"] {
        g.upsert_node(quiet(id, NodeKind::SqsQueue, if id == "orders" { 9.0 } else { 0.0 }));
    }
    let redrive = Evidence {
        kind: EvidenceKind::Declared,
        source: "sqs:redrive_policy".into(),
        detail: Some("dead-letter queue".into()),
        seen_at: chrono::Utc::now(),
    };
    g.add_evidence(&"orders".into(), &"orders-dlq".into(), EdgeKind::Publishes, redrive);
    let unused: Vec<String> = lifecycle(&g).into_iter().map(|l| l.node.0).collect();
    assert_eq!(unused, ["forgotten"]);
}

#[test]
fn what_is_busy_is_in_use_even_when_nothing_is_seen_using_it() {
    let mut g = ArchGraph::new();
    g.upsert_node(quiet("sync", NodeKind::DynamoTable, 5.5));
    g.upsert_node(Node::new("exports", NodeKind::S3Bucket, "exports"));
    // Nothing seen talks to these, but they have work: connections open, a CPU that isn't resting.
    let gauge = |id: &str, kind: NodeKind, key: &str, value: f64| {
        let mut n = Node::new(id, kind, id);
        n.attrs = json!({"metrics": [{"key": key, "stat": "Average", "values": vec![value; 24]}]});
        n
    };
    g.upsert_node(gauge("orders-db", NodeKind::RdsInstance, "connections", 40.0));
    g.upsert_node(gauge("poller", NodeKind::EcsService, "cpu", 22.0));
    g.upsert_node(gauge("old-db", NodeKind::RdsInstance, "connections", 0.0));
    g.upsert_node(gauge("old-box", NodeKind::Ec2Instance, "cpu", 1.6));
    let said: BTreeMap<String, String> = lifecycle(&g).into_iter().map(|l| (l.node.0, l.reason)).collect();
    assert_eq!(said.keys().collect::<Vec<_>>(), ["exports", "old-box", "old-db"]);
    // What it was judged by is said with it.
    assert_eq!(said["old-box"], "No connections seen, in or out, and its CPU peaked at 2%.");
    assert_eq!(said["old-db"], "No connections seen, in or out, and none open to it in the last 24 hours.");
}

#[test]
fn lifecycle_finds_idle_orphaned_and_zombie() {
    let (g, i) = demo();
    let states: BTreeMap<String, LifeState> = i.lifecycle.iter().map(|l| (named(&g, &l.node), l.state)).collect();
    assert_eq!(states.get("nat-legacy-dev"), Some(&LifeState::Zombie), "{states:?}");
    assert_eq!(states.get("legacy-export-job"), Some(&LifeState::Idle), "{states:?}");
    assert_eq!(states.get("migration-2024-sg"), Some(&LifeState::Orphaned), "{states:?}");
    assert!(!states.contains_key("checkout-api"), "active resources are not listed");
    assert_eq!(states.get("ci-deploy-2023"), Some(&LifeState::Orphaned), "unused role: {states:?}");
    assert!(!states.contains_key("reports-worker-role"), "a role in use is not listed");
    let savings: f64 = i.lifecycle.iter().filter_map(|l| l.monthly_cost).sum();
    assert!(savings > 30.0);
}

#[test]
fn error_messages_from_logs_reach_flows_and_the_origin() {
    let (g, i) = demo();
    let origin = i.insights.iter().find(|x| x.kind == "error_origin" && x.title.contains("InvoiceProcessor")).unwrap();
    assert!(origin.detail.contains("Timeout calling https://api.stripe.com"), "{}", origin.detail);
    assert!(origin.action.as_deref().unwrap().contains("answers in time"), "{:?}", origin.action);
    let f = i.flows.iter().find(|f| f.name == "Web requests to checkout").unwrap();
    let top: Vec<(String, &str)> = f.top_errors.iter().map(|e| (named(&g, &e.node), e.message.as_str())).collect();
    assert_eq!(top[0].1, "Timeout calling https://api.stripe.com/v1/invoices after N ms");
    // ECS has no error metric: its error lines count toward the flow.
    assert!(top.iter().any(|(n, m)| n == "checkout-api" && m.contains("connection pool exhausted")), "{top:?}");
    assert!(f.errors_24h >= 26.0 + 7.0, "{}", f.errors_24h);
}

#[test]
fn errors_that_all_came_in_the_last_hours_say_so_not_only_how_many_a_day() {
    let (g, i) = demo();
    let said = |start: &str, i: &Insights| {
        let x = i.insights.iter().find(|x| x.kind == "error_origin" && x.title.contains(start)).unwrap();
        x.detail.clone()
    };
    assert!(
        said("InvoiceProcessor", &i).contains("All of them came in the 3 hours before the scan, 14 in the last one."),
        "{}",
        said("InvoiceProcessor", &i)
    );
    // What callers see is counted where they see it: at the load balancer.
    assert!(
        said("checkout-api", &i).contains("All of them came in the 3 hours before the scan, 8 in the last one."),
        "{}",
        said("checkout-api", &i)
    );

    let within = |i: &Insights| i.flows.iter().find(|f| f.name == "Web requests to checkout").unwrap().errors_within_h;
    assert_eq!(within(&i), Some(3));

    // Errors only its logs count came at an hour nobody knows: nothing is said of all of them.
    let mut logged = ArchGraph::from_snapshot(&g.snapshot());
    let id = g.nodes().find(|n| n.name.contains("InvoiceProcessor") && n.attrs.get("log_errors").is_some()).unwrap().id.clone();
    logged.node_mut(&id).unwrap().attrs["metrics"] = json!([]);
    assert_eq!(within(&analyze(&logged)), None);

    // Errors all day long are how it is, not something that began.
    let mut g = g;
    let id = g.nodes().find(|n| n.name.contains("InvoiceProcessor") && n.attrs.get("log_errors").is_some()).unwrap().id.clone();
    for m in g.node_mut(&id).unwrap().attrs["metrics"].as_array_mut().unwrap().iter_mut().filter(|m| m["key"] == "errors") {
        m["values"][2] = json!(1.0);
    }
    let i = analyze(&g);
    assert!(!said("InvoiceProcessor", &i).contains("All of them"));
    assert_eq!(within(&i), None);
}

#[test]
fn errors_seen_at_two_doors_are_all_recent_only_when_they_are_at_both() {
    let mut g = demo_graph();
    let api = g.nodes().find(|n| n.id.0.ends_with("service/prod-cluster/checkout-api")).unwrap().id.clone();
    let mut door = Node::new("partners-alb", NodeKind::LoadBalancer, "partners-alb");
    door.attrs = json!({"metrics": [
        {"key": "requests", "stat": "Sum", "values": vec![1000.0; 24]},
        {"key": "errors_5xx", "stat": "Sum", "values": vec![10.0; 24]},
    ]});
    g.upsert_node(door);
    let declared =
        || Evidence { kind: EvidenceKind::Declared, source: "test".into(), detail: None, seen_at: "2026-11-20T10:00:00Z".parse().unwrap() };
    g.add_evidence(&"internet".into(), &"partners-alb".into(), EdgeKind::RoutesTo, declared());
    g.add_evidence(&"partners-alb".into(), &api, EdgeKind::RoutesTo, declared());
    infer(&mut g);
    let i = analyze(&g);
    let origin = i.insights.iter().find(|x| x.kind == "error_origin" && x.title == "Errors start at checkout-api").unwrap();
    assert!(origin.detail.contains("through checkout-alb's and partners-alb's 5xx"), "{}", origin.detail);
    assert!(!origin.detail.contains("All of them"), "{}", origin.detail);
}

#[test]
fn a_component_two_flows_share_charges_each_its_share_of_errors() {
    // InvoiceProcessor's 26 errors a day come in through checkout (43k runs a day) and MonthlyClose
    // (once a day): each flow is charged the share its runs make up, not all of them.
    let (g, i) = demo();
    let close = i.flows.iter().find(|f| f.name == "MonthlyClose runs").unwrap();
    assert!(close.errors_24h < 1.0, "{}", close.errors_24h);
    assert!(close.top_errors.iter().all(|e| e.count < 1.0), "{:?}", close.top_errors);
    let web = i.flows.iter().find(|f| f.name == "Web requests to checkout").unwrap();
    assert!(web.errors_24h >= 26.0 + 7.0 - 0.01, "{}", web.errors_24h);
    let _ = g;
}

#[test]
fn a_failure_on_the_callers_path_counts_once_and_each_component_says_its_own() {
    // checkout-api's errors reach the caller as checkout-alb's 5xx: the same failures, seen twice
    // along the synchronous path, count once (the most any of its components saw). The background
    // adds its own (InvoiceProcessor's 26).
    let (g, i) = demo();
    let web = i.flows.iter().find(|f| f.name == "Web requests to checkout").unwrap();
    let at = |name: &str| web.errors_at.iter().find(|e| named(&g, &e.node) == name).map(|e| e.count);
    assert_eq!(at("checkout-alb").map(f64::round), Some(12.0), "{:?}", web.errors_at);
    assert_eq!(at("checkout-api").map(f64::round), Some(7.0), "{:?}", web.errors_at);
    assert!((web.errors_24h - (26.0 + 12.0)).abs() < 0.5, "{}", web.errors_24h);
}

#[test]
fn what_the_caller_sees_comes_first_and_the_background_apart() {
    // Checkout's callers see checkout-api's errors (as checkout-alb's 5xx); InvoiceProcessor's
    // happen in the background. Both are where errors start; what callers see is said first.
    let (g, i) = demo();
    let origins: Vec<&super::Insight> = i.insights.iter().filter(|x| x.kind == "error_origin").collect();
    assert_eq!(origins[0].title, "Errors start at checkout-api", "{origins:?}");
    let lit: Vec<String> = origins[0].nodes.iter().map(|n| named(&g, n)).collect();
    assert!(lit.contains(&"checkout-alb".to_string()), "{lit:?}");
    assert!(origins.iter().any(|x| x.title == "In the background, errors start at InvoiceProcessor"), "{origins:?}");
    // The same numbers as the flow: what callers see, how many start at checkout-api, and the rest.
    let d = &origins[0].detail;
    assert!(d.contains("see 12 errors a day (0.03% of runs), through checkout-alb's 5xx"), "{d}");
    assert!(d.contains("7 start at checkout-api") && d.contains("no cause for the other 5"), "{d}");
    // The detail gives the numbers; the action doesn't claim the message is all of them.
    let action = origins[0].action.as_deref().unwrap();
    assert!(!action.contains('%'), "{action}");
    assert!(!d.contains("it calls"), "{d}");
}

#[test]
fn a_flow_nobody_calls_has_no_callers_to_see_its_errors() {
    // MonthlyClose starts on a schedule: when it fails at its start, that is background work, not
    // what a caller sees.
    let mut g = demo_graph();
    let close = g.nodes().find(|n| n.name == "BillingStack-prod-MonthlyClose").unwrap().id.clone();
    let n = g.node_mut(&close).unwrap();
    n.attrs["metrics"] = serde_json::json!([
        {"key": "started", "values": [1.0]},
        {"key": "failed", "values": [3.0]}
    ]);
    infer(&mut g);
    let i = analyze(&g);
    let origin = i.insights.iter().find(|x| x.kind == "error_origin" && x.nodes.contains(&close)).expect("an origin at MonthlyClose");
    assert_eq!(origin.title, "In the background, errors start at MonthlyClose", "{origin:?}");
    assert!(!origin.detail.contains("Callers"), "{}", origin.detail);
}

#[test]
fn errors_that_start_where_two_flows_go_are_counted_whole() {
    // MonthlyClose made as busy as checkout: InvoiceProcessor's 26 errors a day split between the
    // two flows, and where they start still says all 26, naming both.
    let mut g = demo_graph();
    let web = g.nodes().find(|n| n.name == "checkout-alb").unwrap().id.clone();
    let close = g.nodes().find(|n| n.name == "BillingStack-prod-MonthlyClose").unwrap().id.clone();
    infer(&mut g);
    let runs = analyze(&g).flows.iter().find(|f| f.nodes.contains(&web)).and_then(|f| f.runs_24h).unwrap();
    g.node_mut(&close).unwrap().attrs["metrics"] = serde_json::json!([{"key": "started", "values": [runs]}]);
    let i = analyze(&g);
    let origin = i.insights.iter().find(|x| x.title == "In the background, errors start at InvoiceProcessor").expect("origin");
    assert!(origin.detail.starts_with("26 errors a day"), "{}", origin.detail);
    assert!(origin.detail.contains("MonthlyClose runs") && origin.detail.contains("Web requests to checkout"), "{}", origin.detail);
}

#[test]
fn each_flow_says_what_saturates_first_in_it() {
    // reports-worker is the first to reach its limit in the uploads flow (1.47×): the list says so,
    // with the priority the flow's panel shows, besides the account's first (checkout-orders-db).
    let (_, i) = demo();
    let worker = i.insights.iter().find(|x| x.kind == "bottleneck" && x.title.starts_with("reports-worker")).expect("reports-worker");
    assert_eq!(worker.priority, super::Priority::Medium);
    assert!(worker.detail.contains("Files uploaded to reports-uploads"), "{}", worker.detail);
    assert!(i.insights.iter().any(|x| x.kind == "bottleneck" && x.title == "checkout-orders-db reaches its limit first"));
}

#[test]
fn a_limit_is_to_act_on_now_only_when_it_is_close() {
    // checkout-orders-db reaches its limit at 1.25× today's traffic, reports-worker at 1.47×: both
    // to plan for. Red is kept for what hurts today, or a limit less than 1.2× away.
    let (_, i) = demo();
    let limits: Vec<(&str, super::Priority)> =
        i.insights.iter().filter(|x| x.kind == "bottleneck").map(|x| (x.title.as_str(), x.priority)).collect();
    assert!(limits.contains(&("checkout-orders-db reaches its limit first", super::Priority::Medium)), "{limits:?}");
    assert!(limits.iter().all(|(_, p)| *p != super::Priority::High), "{limits:?}");
}

#[test]
fn an_api_behind_its_cdn_is_one_flow_not_two() {
    // The load balancer has a public address of its own, but its CDN is how people get to it.
    let mut g = demo_graph();
    let alb = g.nodes().find(|n| n.name == "checkout-alb").unwrap().id.clone();
    let declared =
        Evidence { kind: EvidenceKind::Declared, source: "test".into(), detail: None, seen_at: "2026-11-20T10:00:00Z".parse().unwrap() };
    assert!(g.add_evidence(&NodeId("internet".into()), &alb, EdgeKind::RoutesTo, declared));
    infer(&mut g);
    let to_checkout: Vec<Flow> =
        analyze(&g).flows.into_iter().filter(|f| f.trigger == Trigger::Internet && f.app.as_deref() == Some("checkout")).collect();
    assert_eq!(to_checkout.iter().filter(|f| f.nodes.contains(&alb)).count(), 1);
    assert!(to_checkout.iter().all(|f| f.entry != alb));
}

#[test]
fn a_public_load_balancer_behind_an_api_nobody_reaches_keeps_its_flow() {
    // An API with its public endpoint turned off has no way in: what it routes to is still reached on its own.
    let g = demo_graph();
    let alb = g.nodes().find(|n| n.name == "checkout-alb").unwrap().id.clone();
    let cdn = g.nodes().find(|n| n.name == "checkout-cdn").unwrap().id.clone();
    let declared =
        || Evidence { kind: EvidenceKind::Declared, source: "test".into(), detail: None, seen_at: "2026-11-20T10:00:00Z".parse().unwrap() };
    let mut closed = ArchGraph::default();
    closed.upsert_node(g.node(&NodeId("internet".into())).unwrap().clone());
    closed.upsert_node(g.node(&alb).unwrap().clone());
    closed.upsert_node(g.node(&cdn).unwrap().clone());
    let api = NodeId("api".into());
    closed.upsert_node(Node::new("api", NodeKind::EcsService, "checkout-api"));
    let route = |g: &mut ArchGraph, from: &NodeId, to: &NodeId| assert!(g.add_evidence(from, to, EdgeKind::RoutesTo, declared()));
    let internet = NodeId("internet".into());
    route(&mut closed, &alb, &api);
    route(&mut closed, &cdn, &alb);
    route(&mut closed, &internet, &alb);
    let entries = |g: &ArchGraph| analyze(g).flows.into_iter().map(|f| f.entry).collect::<Vec<_>>();
    assert_eq!(entries(&closed), std::slice::from_ref(&alb), "what routes to it is not reached from the internet");

    // Two front doors that route to each other are one flow, never none.
    route(&mut closed, &internet, &cdn);
    route(&mut closed, &alb, &cdn);
    assert_eq!(entries(&closed).len(), 1);
}

#[test]
fn a_limit_far_from_todays_traffic_is_not_worth_a_word() {
    // An account with little traffic saturates nowhere: "at 900,000× today's traffic" is no news.
    let (g, i) = demo();
    let far: Vec<Capacity> = i.capacity.iter().map(|c| Capacity { headroom: 12.0, ..c.clone() }).collect();
    assert!(!super::rules::insights(&g, &i.flows, &far).iter().any(|x| x.kind == "bottleneck"));
}

#[test]
fn a_load_too_small_to_round_is_said_as_such() {
    assert_eq!(super::capacity::about(0.004, "concurrent executions"), "less than 0.1 concurrent executions at the busiest hour");
    assert_eq!(super::capacity::about(2.34, "requests per second"), "about 2.3 requests per second at the busiest hour");
}

#[test]
fn flows_of_one_app_with_one_name_are_told_apart_by_where_they_start() {
    let mut g = demo_graph();
    let cdn = g.nodes().find(|n| n.name == "checkout-cdn").unwrap().clone();
    let api = g.nodes().find(|n| n.name == "checkout-api").unwrap().id.clone();
    let mut other = Node::new("arn:aws:cloudfront::111122223333:distribution/ADMIN", NodeKind::CloudFront, "checkout-admin-cdn");
    other.tags = cdn.tags.clone();
    let id = other.id.clone();
    g.upsert_node(other);
    let internet = NodeId("internet".into());
    let declared =
        || Evidence { kind: EvidenceKind::Declared, source: "test".into(), detail: None, seen_at: "2026-11-20T10:00:00Z".parse().unwrap() };
    assert!(g.add_evidence(&internet, &id, EdgeKind::RoutesTo, declared()));
    assert!(g.add_evidence(&id, &api, EdgeKind::RoutesTo, declared()));
    infer(&mut g);
    let names: Vec<String> = analyze(&g).flows.into_iter().map(|f| f.name).collect();
    assert!(names.contains(&"Web requests to checkout-cdn".to_string()), "{names:?}");
    assert!(names.contains(&"Web requests to checkout-admin-cdn".to_string()), "{names:?}");
    assert!(!names.contains(&"Web requests to checkout".to_string()), "{names:?}");
    assert!(names.contains(&"MonthlyClose runs".to_string()), "the rest keep theirs: {names:?}");
}

#[test]
fn where_errors_start_names_only_the_flows_charged_with_them() {
    // MonthlyClose goes through InvoiceProcessor once a day; its errors come in with checkout.
    let (_, i) = demo();
    let origin = i.insights.iter().find(|x| x.kind == "error_origin" && x.title.contains("InvoiceProcessor")).unwrap();
    assert!(origin.detail.contains("Web requests to checkout"), "{}", origin.detail);
    assert!(!origin.detail.contains("MonthlyClose"), "{}", origin.detail);
}

#[test]
fn upload_flow_reaches_an_ec2_worker_known_only_through_iam() {
    let (g, i) = demo();
    let f = i.flows.iter().find(|f| f.name == "Files uploaded to reports-uploads").expect("upload flow");
    assert_eq!(f.trigger, Trigger::Event);
    let hops: Vec<(String, String, bool)> = f.hops.iter().map(|h| (named(&g, &h.from), named(&g, &h.to), h.inferred)).collect();
    assert!(hops.contains(&("reports-jobs".into(), "reports-worker".into(), true)), "{hops:?}");
    assert!(hops.contains(&("reports-worker".into(), "reports-output".into(), true)), "{hops:?}");
    assert!(hops.contains(&("reports-worker".into(), "reports-uploads".into(), true)), "the worker reads the upload: {hops:?}");
    assert!(!hops.iter().any(|(_, t, _)| t == "reports-jobs-dlq"), "the DLQ is the failure path: {hops:?}");
    assert!(f.runs_24h.is_some(), "counted by the queue it feeds");
    // IAM edges are not followed for resources whose configuration we can read.
    let checkout = i.flows.iter().find(|f| f.name == "Web requests to checkout").unwrap();
    assert!(!checkout.hops.iter().any(|h| h.inferred), "checkout is mapped from configuration");
}

#[test]
fn a_flow_says_where_its_errors_are_not_measured() {
    // reports-worker is an EC2 instance: no error metric and no logs, so its flow's zero is not a count.
    let (g, i) = demo();
    let uploads = i.flows.iter().find(|f| f.name == "Files uploaded to reports-uploads").unwrap();
    let names: Vec<String> = uploads.unmeasured.iter().map(|n| named(&g, n)).collect();
    assert_eq!(names, ["reports-worker"]);
    let checkout = i.flows.iter().find(|f| f.name == "Web requests to checkout").unwrap();
    assert!(checkout.unmeasured.is_empty(), "{:?}", checkout.unmeasured);
}

#[test]
fn errors_only_a_load_balancer_returns_are_not_said_to_start_there() {
    // Without checkout-api's logs, only checkout-alb's 5xx are known: what it routes to returns them.
    let mut g = demo_graph();
    let api = g.nodes().find(|n| n.name == "checkout-api" && n.attrs.get("log_errors").is_some()).unwrap().id.clone();
    g.node_mut(&api).unwrap().attrs.as_object_mut().unwrap().remove("log_errors");
    infer(&mut g);
    let i = analyze(&g);
    let origin =
        i.insights.iter().find(|x| x.kind == "error_origin" && x.title.contains("checkout-alb")).expect("an origin at checkout-alb");
    assert_eq!(origin.title, "Errors come back through checkout-alb", "{origin:?}");
    assert!(origin.detail.contains("returned by what checkout-alb routes to"), "{}", origin.detail);
    assert!(!origin.detail.contains("start at checkout-alb"), "{}", origin.detail);
}
