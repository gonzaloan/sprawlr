//! Error lines from CloudWatch Logs, counted with Logs Insights and kept only as patterns
//! (see `sprawlr_domain::logs`). Opt-in: Logs Insights reads log content and bills per GB scanned.

use crate::{Progress, ScanContext};
use aws_sdk_cloudwatchlogs::types::{QueryStatus, ResultField};
use chrono::{DateTime, Utc};
use sprawlr_domain::logs::{group, LogErrors, Row};
use sprawlr_domain::{ArchGraph, NodeId};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::time::Duration;

pub const HOURS: u32 = 24;
/// StartQuery accepts at most 50 log groups.
const PER_QUERY: usize = 50;

/// Error lines, grouped by log group and their first 400 characters. Patterns are merged
/// afterwards, on our side, so ids and numbers do not split one error into many rows.
pub const QUERY: &str = r#"fields @timestamp, @log, substr(@message, 0, 400) as msg
| filter @message like /(?i)(\berror\b|exception|\bfatal\b|\bpanic\b|traceback|timed out|\bunhandled\b)/
| stats count(*) as n, max(@timestamp) as last by @log, msg
| sort n desc
| limit 5000"#;

/// Log groups a resource writes to, recorded by the scanner on the node.
fn groups_of(n: &sprawlr_domain::Node) -> Vec<String> {
    n.attrs.get("log_groups").and_then(|v| v.as_array()).into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect()
}

/// `@log` is `<account>:<log group>`.
pub fn log_group_of(field: &str) -> &str {
    match field.split_once(':') {
        Some((acct, rest)) if acct.chars().all(|c| c.is_ascii_digit()) => rest,
        _ => field,
    }
}

pub fn rows_by_group(results: &[Vec<ResultField>]) -> BTreeMap<String, Vec<Row>> {
    let mut out: BTreeMap<String, Vec<Row>> = BTreeMap::new();
    for r in results {
        let get = |k: &str| r.iter().find(|f| f.field() == Some(k)).and_then(|f| f.value());
        let (Some(log), Some(msg)) = (get("@log"), get("msg")) else { continue };
        let count = get("n").and_then(|v| v.parse::<f64>().ok()).unwrap_or(1.0);
        out.entry(log_group_of(log).to_string()).or_default().push(Row {
            message: msg.to_string(),
            count,
            last_seen: get("last").map(String::from),
        });
    }
    out
}

/// The log groups to query in a region, with who writes to each. `of` is what bounds the bill: only the
/// components asked for, or all of them.
fn wanted_groups(g: &ArchGraph, of: Option<&BTreeSet<NodeId>>, region: &str) -> BTreeMap<String, Vec<NodeId>> {
    let mut wanted: BTreeMap<String, Vec<NodeId>> = BTreeMap::new();
    for n in g.nodes().filter(|n| n.region.as_deref() == Some(region) && of.is_none_or(|ids| ids.contains(&n.id))) {
        for lg in groups_of(n) {
            wanted.entry(lg).or_default().push(n.id.clone());
        }
    }
    wanted
}

/// What reading a set of log groups gave.
#[derive(Default)]
struct Reads {
    rows: BTreeMap<String, Vec<Row>>,
    /// Groups whose query never finished. They are not known to be free of errors.
    unread: BTreeSet<String>,
}

/// Keeps what was read on each component, merged into patterns. One with a group that could not be read
/// stays as it was: "no errors" is only said of logs that were read.
fn keep(g: &mut ArchGraph, wanted: &BTreeMap<String, Vec<NodeId>>, queried: &[String], reads: &Reads, at: DateTime<Utc>) {
    let mut per_node: BTreeMap<&NodeId, BTreeSet<&String>> = BTreeMap::new();
    for lg in queried {
        for id in wanted.get(lg).into_iter().flatten() {
            per_node.entry(id).or_default().insert(lg);
        }
    }
    for (id, lgs) in per_node {
        if lgs.iter().any(|lg| reads.unread.contains(*lg)) {
            continue;
        }
        let (total, patterns) = group(lgs.iter().flat_map(|lg| reads.rows.get(*lg).cloned().unwrap_or_default()));
        let l = LogErrors { hours: HOURS, log_groups: lgs.into_iter().cloned().collect(), total, patterns, read_at: Some(at) };
        if let Some(n) = g.node_mut(id) {
            if !n.attrs.is_object() {
                n.attrs = serde_json::json!({});
            }
            n.attrs["log_errors"] = serde_json::to_value(l).unwrap_or_default();
        }
    }
}

pub async fn apply(g: &mut ArchGraph, of: Option<&BTreeSet<NodeId>>, ctx: &ScanContext, progress: &Progress) -> Vec<String> {
    match run(g, of, ctx, progress).await {
        Ok(w) => w,
        Err(e) => vec![format!("{}/logs: {}", ctx.region, crate::describe(&e))],
    }
}

async fn run(g: &mut ArchGraph, of: Option<&BTreeSet<NodeId>>, ctx: &ScanContext, progress: &Progress) -> anyhow::Result<Vec<String>> {
    let wanted = wanted_groups(g, of, &ctx.region);
    if wanted.is_empty() {
        return Ok(vec![]);
    }
    let c = aws_sdk_cloudwatchlogs::Client::new(&ctx.sdk);

    // A query fails if any group is missing (a function that never ran has none).
    let mut existing: HashSet<String> = HashSet::new();
    let mut pages = c.describe_log_groups().into_paginator().send();
    while let Some(page) = pages.next().await {
        existing.extend(page?.log_groups().iter().filter_map(|l| l.log_group_name().map(String::from)));
    }
    let groups: Vec<String> = wanted.keys().filter(|lg| existing.contains(*lg)).cloned().collect();
    if groups.is_empty() {
        return Ok(vec![]);
    }

    progress(format!("{}: reading error lines from {} log groups", ctx.region, groups.len()));
    let end = Utc::now().timestamp();
    let start = end - i64::from(HOURS) * 3600;
    let mut reads = Reads::default();
    let mut warnings = Vec::new();
    for batch in groups.chunks(PER_QUERY) {
        let id = c
            .start_query()
            .set_log_group_names(Some(batch.to_vec()))
            .start_time(start)
            .end_time(end)
            .query_string(QUERY)
            .send()
            .await?
            .query_id()
            .unwrap_or_default()
            .to_string();
        let mut ended = None;
        for _ in 0..90 {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let r = c.get_query_results().query_id(&id).send().await?;
            match r.status() {
                Some(QueryStatus::Complete) => {
                    for (lg, list) in rows_by_group(r.results()) {
                        reads.rows.entry(lg).or_default().extend(list);
                    }
                    ended = Some(QueryStatus::Complete);
                    break;
                }
                Some(s @ (QueryStatus::Failed | QueryStatus::Cancelled | QueryStatus::Timeout)) => {
                    warnings.push(format!("{}/logs: a Logs Insights query ended as {}", ctx.region, s.as_str()));
                    ended = Some(s.clone());
                    break;
                }
                _ => {}
            }
        }
        if ended != Some(QueryStatus::Complete) {
            reads.unread.extend(batch.iter().cloned());
        }
        if ended.is_none() {
            let _ = c.stop_query().query_id(&id).send().await;
            warnings.push(format!("{}/logs: a Logs Insights query took over 90 s and was stopped", ctx.region));
        }
    }

    keep(g, &wanted, &groups, &reads, Utc::now());
    Ok(warnings)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sprawlr_domain::{Node, NodeKind};

    fn field(k: &str, v: &str) -> ResultField {
        ResultField::builder().field(k).value(v).build()
    }

    fn writing_to(id: &str, groups: &[&str]) -> Node {
        let mut n = Node::new(id, NodeKind::LambdaFunction, id);
        n.region = Some("us-east-1".into());
        n.attrs = serde_json::json!({ "log_groups": groups });
        n
    }

    fn graph(nodes: Vec<Node>) -> ArchGraph {
        let mut g = ArchGraph::default();
        for n in nodes {
            g.upsert_node(n);
        }
        g
    }

    #[test]
    fn only_the_logs_of_what_was_asked_for_are_queried() {
        let mut elsewhere = writing_to("c", &["/c"]);
        elsewhere.region = Some("eu-west-1".into());
        let g = graph(vec![writing_to("a", &["/a", "/shared"]), writing_to("b", &["/b", "/shared"]), elsewhere]);
        let groups = |of: Option<&BTreeSet<NodeId>>| wanted_groups(&g, of, "us-east-1").into_keys().collect::<Vec<_>>();
        assert_eq!(groups(Some(&BTreeSet::from(["a".into()]))), ["/a", "/shared"]);
        assert_eq!(groups(None), ["/a", "/b", "/shared"]);
        assert!(groups(Some(&BTreeSet::new())).is_empty());
    }

    #[test]
    fn logs_that_could_not_be_read_are_not_logs_without_errors() {
        let mut g = graph(vec![writing_to("a", &["/a"]), writing_to("b", &["/b", "/late"]), writing_to("c", &["/late"])]);
        g.node_mut(&"c".into()).unwrap().attrs["log_errors"] = serde_json::json!({ "total": 7.0 });
        let wanted = wanted_groups(&g, None, "us-east-1");
        let row = Row { message: "boom".into(), count: 2.0, last_seen: None };
        let reads = Reads { rows: BTreeMap::from([("/b".into(), vec![row])]), unread: BTreeSet::from(["/late".into()]) };
        keep(&mut g, &wanted, &["/a".into(), "/b".into(), "/late".into()], &reads, Utc::now());
        let total = |id: &str| g.node(&id.into()).unwrap().attrs.get("log_errors").map(|l| l["total"].as_f64().unwrap());
        assert_eq!(total("a"), Some(0.0), "read, and it wrote none");
        assert_eq!(total("b"), None, "half of its logs is not an answer");
        assert_eq!(total("c"), Some(7.0), "what was read before stays");
    }

    #[test]
    fn rows_are_grouped_by_log_group() {
        let results = vec![
            vec![
                field("@log", "123456789012:/aws/lambda/Invoice"),
                field("msg", "[ERROR] Timeout after 3012 ms"),
                field("n", "11"),
                field("last", "2026-11-24 11:52:03.120"),
            ],
            vec![field("@log", "123456789012:/aws/lambda/Invoice"), field("msg", "[ERROR] Timeout after 2999 ms"), field("n", "8")],
            vec![field("@log", "123456789012:/ecs/checkout-api"), field("msg", "pool exhausted"), field("n", "2")],
        ];
        let by = rows_by_group(&results);
        assert_eq!(by["/aws/lambda/Invoice"].len(), 2);
        let (total, p) = group(by["/aws/lambda/Invoice"].clone());
        assert_eq!(total, 19.0);
        assert_eq!(p.len(), 1, "one template: {p:?}");
        assert_eq!(log_group_of("/no/account"), "/no/account");
    }
}
