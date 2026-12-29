//! Findings (things worth a human look) and presentation helpers shared by docs, CLI and app.

use crate::{ArchGraph, EdgeKind, Environment, Health, Node, NodeId, NodeKind};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    High,
    Medium,
    Low,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Finding {
    pub node: NodeId,
    pub rule: String,
    pub severity: Severity,
    pub title: String,
    pub detail: String,
}

impl Finding {
    /// What tells it apart from every other: its rule and its resource, and for a metric, which one
    /// (its title). Titles carry no counts, so it stays the same from one read to the next.
    pub fn key(&self) -> String {
        let of = format!("{}:{}", self.rule, self.node.0);
        if self.rule == "metric_alert" {
            format!("{of}:{}", self.title)
        } else {
            of
        }
    }
}

const STACK_TAG: &str = "aws:cloudformation:stack-name";

/// `BillingStack-prod-InvoiceProcessor9F3A21-XK2` → `InvoiceProcessor`, and `orders-logs-<account>` →
/// `orders-logs`. Mirrors `displayName` in the app.
pub fn display_name(n: &Node) -> String {
    let name = without_account(n);
    let Some(stack) = n.tags.get(STACK_TAG) else { return name };
    let prefix = format!("{}-", stack.to_ascii_lowercase());
    if !name.to_ascii_lowercase().starts_with(&prefix) {
        return name;
    }
    match strip_generated(&name[prefix.len()..]) {
        "" => name,
        shown => shown.to_string(),
    }
}

/// Names that must be unique in all of AWS (buckets) carry the account's number, which says nothing here.
fn without_account(n: &Node) -> String {
    let shown = n.account.as_ref().map(|a| n.name.replacen(&format!("-{a}"), "", 1)).unwrap_or_default();
    if shown.is_empty() {
        n.name.clone()
    } else {
        shown
    }
}

/// The random end CloudFormation gives a name: `CreateOrder-hB2mVfiVSZ1D`.
fn is_random(tail: &str) -> bool {
    (12..=13).contains(&tail.len())
        && tail.chars().all(|c| c.is_ascii_alphanumeric())
        && tail.chars().any(|c| c.is_ascii_digit())
        && tail.chars().any(|c| c.is_ascii_uppercase())
}

/// Removes what CloudFormation and the CDK generate: a random end, a hash starting with a digit, optionally `-XYZ`.
fn strip_generated(rest: &str) -> &str {
    let rest = rest.rsplit_once('-').filter(|(a, b)| !a.is_empty() && is_random(b)).map_or(rest, |(a, _)| a);
    let without_tail = rest
        .rsplit_once('-')
        .filter(|(a, b)| !a.is_empty() && !b.is_empty() && b.chars().all(|c| c.is_ascii_alphanumeric()))
        .map(|(a, _)| a);
    for core in [without_tail, Some(rest)].into_iter().flatten() {
        for (i, c) in core.char_indices().skip(1) {
            if !c.is_ascii_digit() {
                continue;
            }
            let tail = &core[i..];
            let upper = tail.chars().all(|c| c.is_ascii_digit() || c.is_ascii_uppercase());
            let lower = tail.chars().all(|c| c.is_ascii_digit() || c.is_ascii_lowercase());
            if tail.len() >= 6 && (upper || lower) {
                return core[..i].trim_end_matches('-');
            }
        }
    }
    rest
}

pub fn kind_label(k: &NodeKind) -> String {
    use NodeKind::*;
    match k {
        Account => "AWS account",
        Region => "Region",
        AvailabilityZone => "Availability zone",
        Vpc => "VPC",
        Subnet => "Subnet",
        SecurityGroup => "Security group",
        RouteTable => "Route table",
        InternetGateway => "Internet gateway",
        NatGateway => "NAT gateway",
        VpcEndpoint => "VPC endpoint",
        TransitGateway => "Transit gateway",
        CloudFront => "CloudFront distribution",
        ApiGateway => "API Gateway",
        LoadBalancer => "Load balancer",
        TargetGroup => "Target group",
        Route53Zone => "Route 53 zone",
        Ec2Instance => "EC2 instance",
        LambdaFunction => "Lambda function",
        EcsCluster => "ECS cluster",
        EcsService => "ECS service",
        EksCluster => "EKS cluster",
        SqsQueue => "SQS queue",
        SnsTopic => "SNS topic",
        EventBus => "EventBridge bus",
        EventRule => "EventBridge rule",
        StateMachine => "Step Functions state machine",
        KinesisStream => "Kinesis stream",
        RdsInstance => "RDS instance",
        RdsCluster => "Aurora / RDS cluster",
        DynamoTable => "DynamoDB table",
        S3Bucket => "S3 bucket",
        ElastiCache => "ElastiCache",
        IamRole => "IAM role",
        IamPolicy => "IAM policy",
        Secret => "Secret",
        SsmParameter => "SSM parameter",
        KmsKey => "KMS key",
        Internet => "Internet",
        ExternalEndpoint => "External service",
        Other(t) => return t.split("::").skip(1).collect::<Vec<_>>().join(" "),
    }
    .to_string()
}

pub fn verb(k: EdgeKind) -> &'static str {
    use EdgeKind::*;
    match k {
        Invokes => "invokes",
        Reads => "reads",
        Writes => "writes",
        Publishes => "publishes to",
        Subscribes => "subscribes to",
        RoutesTo => "routes to",
        ExposedVia => "exposed via",
        UsesSecret => "uses secret",
        EncryptedWith => "encrypted with",
        AssumesRole => "assumes",
        NetworkReachable => "can reach",
    }
}

fn verb_base(k: EdgeKind) -> &'static str {
    use EdgeKind::*;
    match k {
        Invokes => "invoke",
        Reads => "read",
        Writes => "write to",
        Publishes => "publish to",
        Subscribes => "subscribe to",
        RoutesTo => "route to",
        ExposedVia => "be exposed via",
        UsesSecret => "use the secret",
        EncryptedWith => "encrypt with",
        AssumesRole => "assume",
        NetworkReachable => "reach",
    }
}

pub fn env_name(e: &Environment) -> String {
    match e {
        Environment::Prod => "prod".into(),
        Environment::Staging => "staging".into(),
        Environment::Dev => "dev".into(),
        Environment::Test => "test".into(),
        Environment::Custom(s) => s.clone(),
    }
}

fn env_of(n: &Node) -> Option<String> {
    n.env.as_ref().map(|e| env_name(&e.value))
}

fn attr<'a>(n: &'a Node, key: &str) -> Option<&'a serde_json::Value> {
    n.attrs.get(key)
}

/// Lambda runtimes AWS has deprecated, with the day it stopped patching them and what to move to.
/// From the "Deprecated runtimes" table of AWS's Lambda runtimes page; only dates that page states.
const DEPRECATED_RUNTIMES: &[(&str, &str, &str)] = &[
    ("python2.7", "2021-07-15", "python3.13 or later"),
    ("python3.6", "2022-07-18", "python3.13 or later"),
    ("python3.7", "2023-12-04", "python3.13 or later"),
    ("python3.8", "2024-10-14", "python3.13 or later"),
    ("python3.9", "2025-12-15", "python3.13 or later"),
    ("nodejs10.x", "2021-07-30", "nodejs22.x or later"),
    ("nodejs12.x", "2023-03-31", "nodejs22.x or later"),
    ("nodejs14.x", "2023-12-04", "nodejs22.x or later"),
    ("nodejs16.x", "2024-06-12", "nodejs22.x or later"),
    ("nodejs18.x", "2025-09-01", "nodejs22.x or later"),
    ("go1.x", "2023-12-31", "provided.al2023"),
    ("provided", "2023-12-31", "provided.al2023"),
    ("java8", "2024-01-08", "java21"),
    ("dotnetcore3.1", "2023-04-03", "dotnet8"),
    ("dotnet6", "2024-12-20", "dotnet8"),
    ("ruby2.7", "2023-12-07", "ruby3.3 or later"),
];

/// The finding for a Lambda function whose runtime AWS had stopped patching by `taken_at`: judged
/// on the day of the scan, so the same snapshot says the same thing whenever it is read.
/// One that looks unused is to delete rather than to move.
fn deprecated_runtime(n: &Node, taken_at: DateTime<Utc>, unused: bool) -> Option<String> {
    let runtime = attr(n, "runtime")?.as_str()?;
    let (_, day, target) = DEPRECATED_RUNTIMES.iter().find(|(r, _, _)| *r == runtime)?;
    let day = NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()?;
    let todo = if unused { "It looks unused: delete it, or move it to" } else { "Move it to" };
    (taken_at.date_naive() >= day)
        .then(|| format!("{runtime} stopped getting security patches on {}. {todo} {target}.", day.format("%B %-d, %Y")))
}

/// What each component's variables or traces name, and how that is said. They say which table, bucket
/// or queue it uses and never whether it reads or writes there, so no permission on one is called unused.
fn named_somewhere(g: &ArchGraph) -> std::collections::BTreeMap<(&NodeId, &NodeId), &'static str> {
    let mut out = std::collections::BTreeMap::new();
    for (from, to, e) in g.edges() {
        let read_from = |is_it: fn(&str) -> bool| e.evidence.iter().any(|v| is_it(&v.source));
        if read_from(|source| source.starts_with("env:")) {
            out.insert((&from.id, &to.id), "its configuration names it");
        } else if read_from(|source| source == "xray") {
            out.entry((&from.id, &to.id)).or_insert("it was seen calling it");
        }
    }
    out
}

/// Everything the tool flags for review, most severe first, as of `taken_at` (when the account was read).
pub fn findings(g: &ArchGraph, taken_at: DateTime<Utc>) -> Vec<Finding> {
    let mut out = Vec::new();
    let mut push = |n: &Node, rule: &str, severity: Severity, title: &str, detail: String| {
        out.push(Finding { node: n.id.clone(), rule: rule.into(), severity, title: title.into(), detail })
    };
    let unused: std::collections::BTreeSet<NodeId> = crate::insights::lifecycle(g).into_iter().map(|l| l.node).collect();

    for n in g.nodes() {
        if let Some(keys) = attr(n, "env_plaintext_secret_keys").and_then(|v| v.as_array()).filter(|a| !a.is_empty()) {
            let keys: Vec<&str> = keys.iter().filter_map(|k| k.as_str()).collect();
            push(
                n,
                "plaintext_secret",
                Severity::High,
                "Secret stored as plain text",
                format!("{} is set directly in environment variables. Move it to Secrets Manager.", keys.join(", ")),
            );
        }
        if n.health == Health::Alarm {
            // In an environment known not to be production, nobody is woken up for it.
            let spare = n.env.as_ref().is_some_and(|e| matches!(e.value, Environment::Dev | Environment::Test | Environment::Staging));
            let severity = if spare { Severity::Medium } else { Severity::High };
            push(n, "alarm", severity, "Alarm firing", "A CloudWatch alarm on this resource is in ALARM state.".into());
        }
        if attr(n, "multi_az") == Some(&serde_json::Value::Bool(false)) && env_of(n).as_deref() == Some("prod") {
            push(n, "single_az", Severity::Medium, "Single availability zone", "A zone outage takes this database down.".into());
        }
        if n.kind == NodeKind::Secret && attr(n, "rotation_enabled") == Some(&serde_json::Value::Bool(false)) {
            push(
                n,
                "secret_rotation",
                Severity::Medium,
                "Secret is never rotated",
                "Turn on automatic rotation in Secrets Manager.".into(),
            );
        }
        if let Some(d) = attr(n, "last_accessed_days").and_then(|v| v.as_i64()).filter(|d| *d > 90) {
            push(
                n,
                "secret_unused",
                Severity::Low,
                "Secret not used in 90 days",
                format!("Last read {d} days ago. Delete it if nothing needs it."),
            );
        }
        if attr(n, "publicly_accessible") == Some(&serde_json::Value::Bool(true)) {
            push(
                n,
                "public_database",
                Severity::High,
                "Database is publicly accessible",
                "It has a public IP. Turn off public access and reach it through the VPC.".into(),
            );
        }
        if n.kind == NodeKind::S3Bucket
            && attr(n, "public_access_block") == Some(&serde_json::Value::Bool(false))
            && attr(n, "website") != Some(&serde_json::Value::Bool(true))
        {
            push(
                n,
                "bucket_public_access",
                Severity::Medium,
                "Public access is not fully blocked",
                "Turn on all four S3 Block Public Access settings unless the bucket must be public.".into(),
            );
        }
        if attr(n, "encrypted") == Some(&serde_json::Value::Bool(false)) && matches!(n.kind, NodeKind::RdsCluster | NodeKind::RdsInstance) {
            push(
                n,
                "unencrypted_database",
                Severity::High,
                "Database storage is not encrypted",
                "Encryption can only be enabled by restoring a snapshot into an encrypted copy.".into(),
            );
        }
        if n.kind == NodeKind::LambdaFunction {
            if let Some(detail) = deprecated_runtime(n, taken_at, unused.contains(&n.id)) {
                push(n, "deprecated_runtime", Severity::Medium, "Runtime no longer supported", detail);
            }
        }
        // Telemetry: metric series flagged while reading CloudWatch (errors, 5xx, throttles, backlog).
        for m in attr(n, "metrics").and_then(|v| v.as_array()).into_iter().flatten() {
            if let Some(alert) = m.get("alert").and_then(|a| a.as_str()) {
                let label = m.get("label").and_then(|l| l.as_str()).unwrap_or("Metric");
                push(n, "metric_alert", Severity::Medium, &format!("{label} in the last 24 hours"), format!("{alert}."));
            }
        }
    }

    // Resources with at least one connection confirmed by configuration or traffic: only for
    // those can a permission-only connection be called "not used". For an EC2 instance known
    // only through IAM, the permissions are the best map we have.
    let confirmed: std::collections::BTreeSet<&NodeId> =
        g.edges().filter(|(_, _, e)| e.kind.is_runtime_dependency() && !e.is_permission_only()).map(|(f, _, _)| &f.id).collect();
    let named = named_somewhere(g);
    let mut extra: std::collections::BTreeMap<&NodeId, Vec<(&str, String)>> = std::collections::BTreeMap::new();

    for (from, to, e) in g.edges() {
        if e.kind == EdgeKind::NetworkReachable || e.kind == EdgeKind::AssumesRole || !e.is_permission_only() {
            continue;
        }
        let (fe, te) = (env_of(from), env_of(to));
        let cross = matches!((&fe, &te), (Some(a), Some(b)) if a != b);
        let target = display_name(to);
        let names_it = named.get(&(&from.id, &to.id));
        if cross {
            push(
                from,
                "cross_env_access",
                Severity::High,
                "Can access another environment",
                format!(
                    "IAM allows it to {} {target} ({} → {}), {}",
                    verb_base(e.kind),
                    fe.unwrap(),
                    te.unwrap(),
                    match names_it {
                        Some(how) => format!("and {how}. Point it at its own environment, or remove that permission from its role."),
                        None => "but nothing in its configuration does. Remove that permission from its role.".into(),
                    }
                ),
            );
        } else if confirmed.contains(&from.id) && names_it.is_none() {
            extra.entry(&from.id).or_default().push((verb_base(e.kind), target));
        }
    }
    for (id, list) in extra {
        let Some(n) = g.node(id) else { continue };
        push(
            n,
            "unused_permission",
            Severity::Low,
            if list.len() == 1 { "Permission not seen in use" } else { "Permissions not seen in use" },
            format!(
                "IAM allows it to {}, but nothing in its configuration or traffic does. Remove what it does not need.",
                said_by_verb(&list)
            ),
        );
    }

    // Grants that cover a whole service: one finding per service and policy.
    for n in g.nodes() {
        let mut grouped: std::collections::BTreeMap<(String, String, String), Vec<String>> = std::collections::BTreeMap::new();
        for b in attr(n, "broad_permissions").and_then(|v| v.as_array()).into_iter().flatten() {
            let field = |k: &str| b.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let access = grouped.entry((field("service"), field("policy"), field("pattern"))).or_default();
            let a = field("access");
            if !access.contains(&a) {
                access.push(a);
            }
        }
        for ((service, policy, pattern), access) in grouped {
            let what = match service.as_str() {
                "s3" => "every S3 bucket",
                "dynamodb" => "every DynamoDB table",
                "sqs" => "every SQS queue",
                "sns" => "every SNS topic",
                "lambda" => "every Lambda function",
                "secretsmanager" => "every secret",
                "ssm" => "every SSM parameter",
                "kms" => "every KMS key",
                "events" => "every event bus",
                other => other,
            };
            let verbs = match access.as_slice() {
                [] => "access".to_string(),
                some => in_words(&some.iter().map(String::as_str).collect::<Vec<_>>()),
            };
            push(
                n,
                "broad_permission",
                Severity::Medium,
                "Permission covers a whole service",
                format!("Its role can {verbs} {what} (policy {policy}, resource `{pattern}`). Limit it to the resources it uses."),
            );
        }
    }
    // A role that may do anything: whoever can assume it owns the account. Unused, it is a door
    // left open, not a saving.
    for n in g.nodes().filter(|n| n.kind == NodeKind::IamRole) {
        let everything = attr(n, "access").and_then(|v| v.as_array()).into_iter().flatten().any(|a| {
            a.get("service").and_then(|v| v.as_str()) == Some("*")
                && a.get("everything").and_then(|v| v.as_bool()) == Some(true)
                && a.get("levels").and_then(|v| v.as_array()).is_some_and(|l| l.iter().any(|x| x == "full"))
        });
        if !everything {
            continue;
        }
        let policies: Vec<String> = ["aws_managed_policies", "policies"]
            .iter()
            .filter_map(|k| attr(n, k).and_then(|v| v.as_array()))
            .flatten()
            .filter_map(|p| p.as_str().map(String::from).or_else(|| p.get("name").and_then(|x| x.as_str()).map(String::from)))
            .collect();
        let trust: Vec<crate::iam::Principal> = attr(n, "trust").and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default();
        let who: Vec<String> = trust.iter().map(|p| crate::iam::principal_words(p, n.account.as_deref().unwrap_or_default())).collect();
        let unused = attr(n, "last_used_days").and_then(|v| v.as_f64()).filter(|d| *d >= 90.0);
        push(
            n,
            "full_access_role",
            Severity::High,
            "Role with full access to everything",
            format!(
                "{} lets it do anything in the account{}{}. Delete it if nothing needs it; otherwise limit it to what its job does.",
                if policies.is_empty() { "Its policy".to_string() } else { policies.join(", ") },
                if who.is_empty() { String::new() } else { format!(", and {} can assume it", who.join(" and ")) },
                unused.map(|d| format!("; nothing has used it in {d:.0} days")).unwrap_or_default()
            ),
        );
    }
    out.sort_by(|a, b| a.severity.cmp(&b.severity).then(a.node.cmp(&b.node)));
    out
}

/// Resources that differ between environments of the same app: missing in one, or with
/// different resilience settings. Matched by kind + name without environment words.
pub fn env_differences(g: &ArchGraph, app: &str) -> Vec<String> {
    use std::collections::BTreeMap;
    let members: Vec<&Node> = g.nodes().filter(|n| n.app.as_ref().is_some_and(|a| a.value == app)).collect();
    let envs: BTreeSet<String> = members.iter().filter_map(|n| env_of(n)).collect();
    if envs.len() < 2 {
        return Vec::new();
    }
    let key = |n: &Node| {
        let words: Vec<String> =
            crate::infer::tokens(&display_name(n)).into_iter().filter(|t| crate::infer::env_from_name(t).is_none()).collect();
        format!("{:?}:{}", n.kind, words.join("-"))
    };
    let mut by_key: BTreeMap<String, BTreeMap<String, &Node>> = BTreeMap::new();
    for n in &members {
        if let Some(e) = env_of(n) {
            by_key.entry(key(n)).or_default().insert(e, n);
        }
    }
    let mut out = Vec::new();
    for per_env in by_key.values() {
        // Name it after the prod variant when there is one (`checkout-orders-db`, not `…-dev`).
        let any = per_env.get("prod").copied().unwrap_or_else(|| per_env.values().next().unwrap());
        let name = display_name(any);
        let missing: Vec<&str> = envs.iter().filter(|e| !per_env.contains_key(*e)).map(String::as_str).collect();
        if !missing.is_empty() {
            let present: Vec<&str> = per_env.keys().map(String::as_str).collect();
            out.push(format!("{name} ({}) exists in {} but not in {}.", kind_label(&any.kind), in_words(&present), in_words(&missing)));
            continue;
        }
        for attr_key in ["multi_az", "desired", "encrypted", "instances", "memory_mb", "images", "runtime"] {
            let shown = |v: &serde_json::Value| match v {
                // Container images: compare the tags people recognise, not registry URLs.
                serde_json::Value::Array(a) => a
                    .iter()
                    .filter_map(|x| x.as_str())
                    .map(|x| x.rsplit('/').next().unwrap_or(x).to_string())
                    .collect::<Vec<_>>()
                    .join(", "),
                serde_json::Value::String(x) => x.clone(),
                other => other.to_string(),
            };
            let vals: BTreeMap<&String, String> = per_env.iter().filter_map(|(e, n)| Some((e, shown(attr(n, attr_key)?)))).collect();
            let distinct: BTreeSet<&String> = vals.values().collect();
            if distinct.len() > 1 {
                let parts: Vec<String> = vals.iter().map(|(e, v)| format!("{v} in {e}")).collect();
                out.push(format!("{name}: `{attr_key}` is {}.", parts.join(", ")));
            }
        }
    }
    out
}

/// "write to a, b and c, and read x": what one may do, each verb once and each set of things once
/// ("read and write to a and b"), naming at most four of them.
fn said_by_verb(list: &[(&str, String)]) -> String {
    const NAMED: usize = 4;
    let mut verbs: Vec<(&str, Vec<&str>)> = Vec::new();
    for (verb, target) in list {
        match verbs.iter_mut().find(|(v, _)| v == verb) {
            Some((_, targets)) => targets.push(target),
            None => verbs.push((verb, vec![target])),
        }
    }
    let mut groups: Vec<(Vec<&str>, Vec<&str>)> = Vec::new();
    for (verb, targets) in verbs {
        match groups.iter_mut().find(|(_, same)| *same == targets) {
            Some((said, _)) => said.push(verb),
            None => groups.push((vec![verb], targets)),
        }
    }
    let said: Vec<String> = groups
        .into_iter()
        .map(|(verbs, targets)| {
            let more = format!("{} more", targets.len().saturating_sub(NAMED));
            let named = targets.iter().copied().take(NAMED).chain((targets.len() > NAMED).then_some(more.as_str())).collect::<Vec<_>>();
            format!("{} {}", in_words(&verbs), in_words(&named))
        })
        .collect();
    said.join(", and ")
}

/// "a, b and c".
pub(crate) fn in_words(items: &[&str]) -> String {
    match items {
        [] => String::new(),
        [one] => one.to_string(),
        [init @ .., last] => format!("{} and {last}", init.join(", ")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::demo_graph;
    use crate::infer::infer;
    use crate::{Evidence, EvidenceKind};

    fn named(name: &str) -> Node {
        let mut n = Node::new("x", NodeKind::LambdaFunction, name);
        n.tags.insert(STACK_TAG.into(), "BillingStack-prod".into());
        n
    }

    #[test]
    fn two_metrics_of_one_resource_are_two_findings() {
        let mut g = crate::ArchGraph::default();
        let mut n = named("BillingStack-prod-InvoiceProcessor9F3A21-XK2");
        let metric = |label: &str| serde_json::json!({ "label": label, "alert": "12 today" });
        n.attrs = serde_json::json!({ "metrics": [metric("Errors"), metric("Throttles")] });
        g.upsert_node(n);
        let s = g.snapshot();
        let keys: std::collections::BTreeSet<String> = s.findings.iter().map(Finding::key).collect();
        assert_eq!(keys.len(), 2, "{keys:?}");
        let items: std::collections::BTreeSet<String> = s.status.unwrap().items.into_iter().map(|i| i.key).collect();
        assert!(keys.is_subset(&items), "{items:?}");
    }

    #[test]
    fn cloudformation_names_are_cleaned() {
        assert_eq!(display_name(&named("BillingStack-prod-InvoiceProcessor9F3A21-XK2")), "InvoiceProcessor");
        assert_eq!(display_name(&named("BillingStack-prod-InvoicesTable7D1E0A-1ABC")), "InvoicesTable");
        assert_eq!(display_name(&named("billingstack-prod-invoicepdfs3c2b1a-9zz")), "invoicepdfs");
        assert_eq!(display_name(&named("BillingStack-prod-MonthlyClose")), "MonthlyClose");
        assert_eq!(display_name(&named("unrelated-name")), "unrelated-name");
        // CloudFormation's own random end, without the CDK's hash.
        assert_eq!(display_name(&named("BillingStack-prod-CreateOrder-hB2mVfiVSZ1D")), "CreateOrder");
        assert_eq!(display_name(&named("BillingStack-prod-notifications")), "notifications");
        assert_eq!(display_name(&named("billingstack-prod-logs-3c2b1a-9zz")), "logs");
        // The account number a bucket carries to be unique, with or without a stack.
        let mut bucket = named("billingstack-prod-site-111122223333");
        bucket.account = Some("111122223333".into());
        assert_eq!(display_name(&bucket), "site");
        bucket.name = "orders-logs-111122223333".into();
        assert_eq!(display_name(&bucket), "orders-logs");
    }

    #[test]
    fn a_role_that_may_do_anything_is_a_risk_to_act_on_even_unused() {
        // ci-deploy-2023 has AdministratorAccess, GitHub Actions can assume it, and nothing has
        // used it in 410 days: a door left open, not a saving.
        let mut g = demo_graph();
        infer(&mut g);
        let all: Vec<Finding> = findings(&g, scanned_on("2026-11-24")).into_iter().filter(|f| f.rule == "full_access_role").collect();
        // reports-worker-role has every DynamoDB action on every table: broad, said apart, but not everything.
        assert_eq!(all.len(), 1, "{all:?}");
        let f = all.into_iter().next().unwrap();
        assert_eq!(f.severity, Severity::High);
        assert!(f.title.contains("full access"), "{}", f.title);
        assert!(
            f.detail.contains("AdministratorAccess") && f.detail.contains("GitHub Actions") && f.detail.contains("410 days"),
            "{}",
            f.detail
        );
    }

    #[test]
    fn who_can_take_on_a_full_access_role_is_said_in_words() {
        // Anyone, a deleted principal and another account's role, as a person reads them.
        let mut g = demo_graph();
        infer(&mut g);
        let role = g.nodes().find(|n| n.name == "ci-deploy-2023").unwrap().id.clone();
        g.node_mut(&role).unwrap().attrs["trust"] = serde_json::json!([
            {"kind": "anyone", "id": "*"},
            {"kind": "deleted", "id": "AROAEXAMPLEUNIQUEID"},
            {"kind": "role", "id": "arn:aws:iam::444455556666:role/deployer"}
        ]);
        let f = findings(&g, scanned_on("2026-11-24")).into_iter().find(|f| f.rule == "full_access_role").unwrap();
        assert!(f.detail.contains("anyone with AWS credentials"), "{}", f.detail);
        assert!(f.detail.contains("a role or user that no longer exists"), "{}", f.detail);
        assert!(f.detail.contains("role deployer in account 444455556666"), "{}", f.detail);
        assert!(!f.detail.contains("AROAEXAMPLEUNIQUEID") && !f.detail.contains(" * "), "{}", f.detail);
    }

    fn scanned_on(day: &str) -> chrono::DateTime<chrono::Utc> {
        format!("{day}T12:00:00Z").parse().unwrap()
    }

    fn lambda_on(runtime: &str) -> ArchGraph {
        let mut g = ArchGraph::new();
        let mut n = Node::new("arn:aws:lambda:us-east-1:111122223333:function:job", NodeKind::LambdaFunction, "job");
        n.attrs = serde_json::json!({ "runtime": runtime });
        g.upsert_node(n);
        g
    }

    fn runtime_findings(g: &ArchGraph, day: &str) -> Vec<Finding> {
        findings(g, scanned_on(day)).into_iter().filter(|f| f.rule == "deprecated_runtime").collect()
    }

    #[test]
    fn a_lambda_on_a_runtime_aws_no_longer_patches_is_to_plan_for() {
        // legacy-export-job runs python3.9, which AWS deprecated on 15 December 2025.
        let mut g = demo_graph();
        infer(&mut g);
        let all = runtime_findings(&g, "2026-11-24");
        assert_eq!(all.len(), 1, "{all:?}");
        let f = &all[0];
        assert!(f.node.0.ends_with("function:legacy-export-job"), "{f:?}");
        assert_eq!(f.severity, Severity::Medium);
        assert_eq!(f.title, "Runtime no longer supported");
        assert_eq!(f.detail, "python3.9 stopped getting security patches on December 15, 2025. It looks unused: delete it, or move it to python3.13 or later.");
    }

    #[test]
    fn a_runtime_is_judged_on_the_day_of_the_scan_not_today() {
        // The day before AWS deprecates it, it is still supported.
        assert!(runtime_findings(&lambda_on("python3.9"), "2025-12-14").is_empty());
        assert_eq!(runtime_findings(&lambda_on("python3.9"), "2025-12-15").len(), 1);
    }

    #[test]
    fn each_deprecated_family_points_to_a_supported_runtime() {
        let after = "2026-11-24";
        for (runtime, target) in [
            ("nodejs18.x", "nodejs22.x or later"),
            ("go1.x", "provided.al2023"),
            ("java8", "java21"),
            ("dotnet6", "dotnet8"),
            ("ruby2.7", "ruby3.3 or later"),
        ] {
            let f = runtime_findings(&lambda_on(runtime), after);
            assert_eq!(f.len(), 1, "{runtime}");
            assert!(f[0].detail.starts_with(runtime) && f[0].detail.ends_with(&format!("ove it to {target}.")), "{}", f[0].detail);
        }
    }

    #[test]
    fn supported_or_unknown_runtimes_are_not_findings() {
        // Supported ones, a container image (no runtime) and one sprawlr has no date for.
        for runtime in ["python3.13", "nodejs22.x", "java21", "provided.al2023", "java8.al2", "made-up1.0"] {
            assert!(runtime_findings(&lambda_on(runtime), "2026-11-24").is_empty(), "{runtime}");
        }
        let mut g = demo_graph();
        infer(&mut g);
        let flagged: Vec<String> = runtime_findings(&g, "2026-11-24").into_iter().map(|f| f.node.0).collect();
        assert!(flagged.iter().all(|id| id.ends_with("legacy-export-job")), "{flagged:?}");
    }

    #[test]
    fn demo_findings_cover_every_rule() {
        let mut g = demo_graph();
        infer(&mut g);
        let rules: BTreeSet<String> = findings(&g, scanned_on("2026-11-24")).into_iter().map(|f| f.rule).collect();
        for r in ["plaintext_secret", "alarm", "cross_env_access", "unused_permission", "deprecated_runtime"] {
            assert!(rules.contains(r), "missing {r}: {rules:?}");
        }
    }

    #[test]
    fn access_to_another_environment_says_what_to_do() {
        let mut g = demo_graph();
        infer(&mut g);
        let cross = findings(&g, scanned_on("2026-11-24")).into_iter().find(|f| f.rule == "cross_env_access").expect("the demo has one");
        assert!(cross.detail.ends_with(" Remove that permission from its role."), "{}", cross.detail);
    }

    /// `sync`, in dev, with what is known of how it uses each resource.
    fn sync_that(knows: &[(&str, NodeKind, Environment, EdgeKind, EvidenceKind, &str)]) -> ArchGraph {
        let mut g = ArchGraph::default();
        let mut add = |id: &str, kind: NodeKind, env: &Environment| {
            let mut n = Node::new(id, kind, id);
            n.env = Some(crate::Inferred { value: env.clone(), method: crate::InferenceMethod::Tag, confidence: 1.0 });
            g.upsert_node(n);
        };
        add("sync", NodeKind::LambdaFunction, &Environment::Dev);
        for (to, kind, env, ..) in knows {
            add(to, kind.clone(), env);
        }
        for (to, _, _, verb, kind, source) in knows {
            let ev = Evidence { kind: *kind, source: (*source).into(), detail: None, seen_at: scanned_on("2026-11-24") };
            g.add_evidence(&"sync".into(), &(*to).into(), *verb, ev);
        }
        g
    }

    fn said(g: &ArchGraph, rule: &str) -> Vec<String> {
        findings(g, scanned_on("2026-11-24")).into_iter().filter(|f| f.rule == rule).map(|f| f.detail).collect()
    }

    #[test]
    fn a_permission_on_what_the_configuration_or_a_trace_names_is_not_called_unused() {
        use {EdgeKind::*, EvidenceKind::*, NodeKind::*};
        for (kind, source) in [(Declared, "env:ORDERS_TABLE"), (Observed, "xray")] {
            // Naming a table doesn't say it is only read: sprawlr's guess is no reason to remove the write.
            let g = sync_that(&[
                ("orders", DynamoTable, Environment::Dev, Reads, kind, source),
                ("orders", DynamoTable, Environment::Dev, Writes, Permitted, "iam:role/sync"),
                ("audit", DynamoTable, Environment::Dev, Writes, Permitted, "iam:role/sync"),
            ]);
            let unused = said(&g, "unused_permission");
            assert_eq!(unused.len(), 1, "{unused:?}");
            assert!(unused[0].contains("write to audit, but nothing") && !unused[0].contains("orders"), "{unused:?}");
        }
    }

    #[test]
    fn sending_to_the_queue_that_only_feeds_it_is_still_not_seen_in_use() {
        use {EdgeKind::*, EvidenceKind::*};
        // An event source says how the queue is used, so a permission to send to it as well is one nothing explains.
        let g = sync_that(&[
            ("jobs", NodeKind::SqsQueue, Environment::Dev, Reads, Declared, "lambda:event_source_mapping"),
            ("jobs", NodeKind::SqsQueue, Environment::Dev, Publishes, Permitted, "iam:role/sync"),
        ]);
        assert_eq!(said(&g, "unused_permission").len(), 1);
    }

    #[test]
    fn access_to_another_environment_says_when_the_component_is_pointed_there() {
        use {EdgeKind::*, EvidenceKind::*, NodeKind::*};
        let cross = |kind: NodeKind, guess: EdgeKind, evidence: EvidenceKind, source: &str, may: EdgeKind| {
            let g = sync_that(&[
                ("orders", kind.clone(), Environment::Prod, guess, evidence, source),
                ("orders", kind, Environment::Prod, may, Permitted, "iam:role/sync"),
            ]);
            said(&g, "cross_env_access")
        };
        assert_eq!(
            cross(DynamoTable, Reads, Declared, "env:ORDERS_TABLE", Writes),
            ["IAM allows it to write to orders (dev → prod), and its configuration names it. Point it at its own environment, or remove that permission from its role."]
        );
        assert_eq!(
            cross(SqsQueue, Publishes, Declared, "env:QUEUE_URL", Reads),
            ["IAM allows it to read orders (dev → prod), and its configuration names it. Point it at its own environment, or remove that permission from its role."]
        );
        assert_eq!(
            cross(DynamoTable, Reads, Observed, "xray", Writes),
            ["IAM allows it to write to orders (dev → prod), and it was seen calling it. Point it at its own environment, or remove that permission from its role."]
        );
    }

    #[test]
    fn permissions_not_used_are_said_once_a_verb() {
        let allowed = |list: &[(&'static str, &str)]| said_by_verb(&list.iter().map(|(v, t)| (*v, t.to_string())).collect::<Vec<_>>());
        assert_eq!(allowed(&[("write to", "a"), ("read", "x"), ("write to", "b"), ("write to", "c")]), "write to a, b and c, and read x");
        assert_eq!(
            allowed(&[("read", "a"), ("read", "b"), ("read", "c"), ("read", "d"), ("read", "e"), ("read", "f")]),
            "read a, b, c, d and 2 more"
        );
        assert_eq!(allowed(&[("read", "a")]), "read a");
        // The same things for each verb are named once.
        assert_eq!(allowed(&[("read", "a"), ("write to", "a"), ("read", "b"), ("write to", "b")]), "read and write to a and b");
    }

    #[test]
    fn a_front_door_open_to_the_internet_is_not_a_finding() {
        // The diagram already draws the internet reaching CloudFront, a public API or a load balancer:
        // that is their job, and saying it again buries what does need attention.
        let mut g = demo_graph();
        infer(&mut g);
        assert!(findings(&g, scanned_on("2026-11-24")).iter().all(|f| f.rule != "internet_entry"));
    }

    #[test]
    fn env_diff_spots_resilience_gaps() {
        let mut g = demo_graph();
        infer(&mut g);
        let d = env_differences(&g, "checkout");
        assert!(d.iter().any(|l| l.contains("multi_az") && l.contains("false in dev")), "{d:?}");
        assert!(d.iter().any(|l| l.contains("checkout-cdn") && l.contains("not in dev")), "{d:?}");
    }
}
