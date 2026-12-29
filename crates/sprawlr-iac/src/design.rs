//! Code from a drawing: a serverless service drawn on the canvas becomes the Terraform (awscc)
//! and CloudFormation an export writes, with what the drawing implies wired in: a role per
//! function allowed what its connections need, environment variables that refer to what it
//! talks to, event source mappings, subscriptions, rules and the permissions that make them
//! work. Pure: the same design gives the same files.
//!
//! `check` and `supported` are mirrored by `app/src/domain/design.ts`, so the panel refuses what
//! the generator would; `tests/design-checks.json` holds the cases both must answer alike.

use crate::model::CodeFile;
use crate::naming;
use crate::plan::{slug, Attr, Export, Origin, Output, Planned, Reference, Val};
use crate::schema::Shape;
use crate::settings::{KeyAttribute, Settings, TIMEOUT_SECONDS};
use crate::starter::{self, Starter};
use crate::{cloudformation, terraform};
use serde::{Deserialize, Serialize};
use serde_json::Number;
use sprawlr_domain::NodeId;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write;

/// What can be drawn: the parts of a serverless service, which need no network to deploy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    HttpApi,
    LambdaFunction,
    SqsQueue,
    SnsTopic,
    EventBus,
    DynamoTable,
    S3Bucket,
}

/// How two drawn components talk, in the direction work moves.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Verb {
    RoutesTo,
    Invokes,
    Reads,
    Writes,
    Publishes,
    DeliversTo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Component {
    pub id: String,
    pub kind: Kind,
    pub name: String,
    #[serde(default, skip_serializing_if = "Settings::is_empty")]
    pub settings: Settings,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Connection {
    pub from: String,
    pub to: String,
    pub verb: Verb,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Design {
    pub name: String,
    pub region: String,
    pub components: Vec<Component>,
    pub connections: Vec<Connection>,
}

/// Whether the generator can turn a connection into code, and if not, what the kind connects to.
pub fn supported(from: Kind, verb: Verb, to: Kind) -> Result<(), &'static str> {
    use Kind::*;
    use Verb::*;
    match (from, verb, to) {
        (HttpApi, RoutesTo, LambdaFunction)
        | (LambdaFunction, Invokes, LambdaFunction)
        | (LambdaFunction, Reads | Writes, DynamoTable | S3Bucket)
        | (LambdaFunction, Publishes, SqsQueue | SnsTopic | EventBus)
        | (SqsQueue, DeliversTo, LambdaFunction)
        | (SnsTopic, DeliversTo, LambdaFunction | SqsQueue)
        | (EventBus, DeliversTo, LambdaFunction) => Ok(()),
        (HttpApi, _, _) => Err("An API routes requests to a Lambda function."),
        (LambdaFunction, _, _) => {
            Err("A function invokes functions, reads and writes tables and buckets, sends to queues, and publishes to topics and buses.")
        }
        (SqsQueue | SnsTopic | EventBus, _, _) => {
            Err("A queue delivers to a function; a topic to a function or a queue; a bus to a function.")
        }
        (DynamoTable | S3Bucket, _, _) => Err("Tables and buckets are read and written by functions; they start nothing here."),
    }
}

/// Whether AWS would take the design as drawn: names it accepts, each once, and connections
/// between drawn components that the generator can write. The error says what to change.
pub fn check(design: &Design) -> Result<(), String> {
    if !fits_name(&design.name, 1) {
        return Err("Name the design with a letter first, then letters, digits, hyphens or underscores, up to 64: its stack and files are named after it.".into());
    }
    if !is_region(&design.region) {
        return Err(format!("{} is not an AWS region (us-east-1, eu-west-1…).", design.region));
    }
    let mut ids = BTreeSet::new();
    let mut names = BTreeSet::new();
    for c in &design.components {
        if !ids.insert(c.id.as_str()) {
            return Err(format!("Two components share the id {}: each needs its own.", c.id));
        }
        name_rule(c)?;
        if !names.insert(code_name(&c.name)) {
            return Err(format!("Two components are named {}: each needs its own name.", c.name));
        }
        c.settings.check(&c.name)?;
    }
    let kind: HashMap<&str, Kind> = design.components.iter().map(|c| (c.id.as_str(), c.kind)).collect();
    let mut drawn = BTreeSet::new();
    let mut routed = BTreeSet::new();
    for l in &design.connections {
        let (Some(&from), Some(&to)) = (kind.get(l.from.as_str()), kind.get(l.to.as_str())) else {
            return Err("A connection joins a component that isn't in the design.".into());
        };
        if l.from == l.to {
            return Err("A component can't connect to itself.".into());
        }
        supported(from, l.verb, to).map_err(String::from)?;
        if !drawn.insert((l.from.as_str(), l.to.as_str(), l.verb)) {
            return Err("The same connection is drawn twice.".into());
        }
        if from == Kind::HttpApi && !routed.insert(l.from.as_str()) {
            return Err("An API routes to one function here: every route goes to it.".into());
        }
        if from == Kind::EventBus {
            let publishers = publishers_of(design, &l.from);
            if publishers == [l.to.as_str()] {
                let (function, bus) = (name_in(design, &l.to), name_in(design, &l.from));
                return Err(format!(
                    "{function} is the only one publishing to {bus}, which delivers to it: it would take its own events, again and again. Have the bus deliver to another function."
                ));
            }
        }
    }
    if let Some(cycle) = endless(design) {
        let names = &cycle[..cycle.len() - 1];
        return Err(if names.len() == 1 {
            format!("{} would invoke itself without end: what it sends comes back to it. Remove one of those connections.", names[0])
        } else {
            format!("{} would invoke each other without end: {}. Remove one of those connections.", listed(names), cycle.join(" → "))
        });
    }
    Ok(())
}

/// "a and b", "a, b and c".
fn listed(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// The first cycle of functions whose work would come back to them without end, by name, in
/// the drawing's order: what a function invokes, and what it sends to a queue, topic or bus
/// reaches the functions they deliver to (a bus never hands a function back its own events).
fn endless(design: &Design) -> Option<Vec<String>> {
    let kind: HashMap<&str, Kind> = design.components.iter().map(|c| (c.id.as_str(), c.kind)).collect();
    // What a queue, topic or bus hands work to: functions, and the functions of the queues it feeds.
    let delivered_from = |m: &str| -> Vec<&str> {
        deliveries(design, m)
            .into_iter()
            .flat_map(|to| if kind.get(to) == Some(&Kind::SqsQueue) { deliveries(design, to) } else { vec![to] })
            .filter(|to| kind.get(to) == Some(&Kind::LambdaFunction))
            .collect()
    };
    let functions: Vec<&str> = design.components.iter().filter(|c| c.kind == Kind::LambdaFunction).map(|c| c.id.as_str()).collect();
    let next: HashMap<&str, Vec<&str>> = functions
        .iter()
        .map(|&f| {
            let reached = functions.iter().copied().filter(|&g| {
                design.connections.iter().any(|l| {
                    l.from == f
                        && match l.verb {
                            Verb::Invokes => l.to == g,
                            Verb::Publishes => {
                                !(kind.get(l.to.as_str()) == Some(&Kind::EventBus) && f == g) && delivered_from(&l.to).contains(&g)
                            }
                            _ => false,
                        }
                })
            });
            (f, reached.collect())
        })
        .collect();
    let mut done = BTreeSet::new();
    functions
        .iter()
        .find_map(|&f| walk(f, &next, &mut Vec::new(), &mut done))
        .map(|cycle| cycle.iter().map(|id| name_in(design, id)).collect())
}

fn deliveries<'a>(design: &'a Design, from: &str) -> Vec<&'a str> {
    design.connections.iter().filter(|l| l.from == from && l.verb == Verb::DeliversTo).map(|l| l.to.as_str()).collect()
}

/// Depth first from `f`: the cycle it closes, if any.
fn walk<'a>(
    f: &'a str,
    next: &HashMap<&'a str, Vec<&'a str>>,
    stack: &mut Vec<&'a str>,
    done: &mut BTreeSet<&'a str>,
) -> Option<Vec<&'a str>> {
    if let Some(at) = stack.iter().position(|&s| s == f) {
        let mut cycle = stack[at..].to_vec();
        cycle.push(f);
        return Some(cycle);
    }
    if !done.insert(f) {
        return None;
    }
    stack.push(f);
    let found = next[f].iter().find_map(|&g| walk(g, next, stack, done));
    stack.pop();
    found
}

/// The functions drawn publishing to a bus, by id.
fn publishers_of<'a>(design: &'a Design, bus: &str) -> Vec<&'a str> {
    design.connections.iter().filter(|p| p.to == bus && p.verb == Verb::Publishes).map(|p| p.from.as_str()).collect()
}

fn name_in(design: &Design, id: &str) -> String {
    design.components.iter().find(|c| c.id == id).map(|c| c.name.clone()).unwrap_or_default()
}

fn fits_name(name: &str, min: usize) -> bool {
    (min..=64).contains(&name.len())
        && name.starts_with(|ch: char| ch.is_ascii_alphabetic())
        && name.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
}

/// A name as the code sees it: `orders-api`, `Orders_API` and `orders_api` are the same one.
fn code_name(name: &str) -> String {
    name.to_ascii_lowercase().replace('_', "-")
}

fn name_rule(c: &Component) -> Result<(), String> {
    let min = if c.kind == Kind::DynamoTable { 3 } else { 1 };
    if fits_name(&c.name, min) {
        Ok(())
    } else {
        Err(format!(
            "\"{}\" can't be a component's name: use {min} to 64 letters, digits, hyphens or underscores, starting with a letter.",
            c.name
        ))
    }
}

/// `us-east-1`, `ap-southeast-2`, `us-gov-west-1`.
fn is_region(r: &str) -> bool {
    let parts: Vec<&str> = r.split('-').collect();
    let (last, words) = parts.split_last().unwrap_or((&"", &[]));
    words.len() >= 2
        && words[0].len() == 2
        && words.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_lowercase()))
        && (1..=3).contains(&last.len())
        && last.chars().all(|c| c.is_ascii_digit())
}

/// What the drawing doesn't say, chosen for the person and listed in the README.
const BATCH_SIZE: u64 = 10;
/// AWS: a queue a function takes from hides a message at least this many times the function's timeout.
const VISIBILITY_TIMEOUTS: u64 = 6;
/// Tries before a message moves to its dead-letter queue: AWS suggests at least 5 for a function.
const MAX_RECEIVES: u64 = 5;
/// How long a dead-letter queue keeps a message: the longest AWS allows, 14 days.
const DLQ_RETENTION_SECONDS: u64 = 14 * 24 * 60 * 60;
/// The variable a function sets as the `Source` of the events it publishes to a bus.
const EVENT_SOURCE: &str = "EVENT_SOURCE";

/// How a function asks a table for an item: "by its key `customerId` and `placedAt`".
fn found_by(table: &Settings) -> String {
    let sort = table.sort_key.as_ref().map_or(String::new(), |k| format!(" and `{}`", k.name));
    format!("by its key `{}`{sort}", table.key().name)
}

fn basic_logs(region: &str) -> String {
    format!("arn:{}:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole", naming::partition(region))
}

fn s(v: &str) -> Val {
    Val::Str(v.to_string())
}

fn obj(shape: Shape, entries: Vec<(&str, Val)>) -> Val {
    Val::Obj(shape, entries.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

fn num(n: u64) -> Val {
    Val::Num(Number::from(n))
}

/// An IAM policy document.
fn policy(statements: Vec<Val>) -> Val {
    obj(Shape::Json, vec![("Version", s("2012-10-17")), ("Statement", Val::List(statements))])
}

/// `ORDERS_TABLE`: what a function's code reads to find what it talks to. The suffix doesn't
/// repeat what the name already says (`emails-queue` → `EMAILS_QUEUE_URL`, `OrdersTable` → `ORDERS_TABLE`).
fn variable(name: &str, suffix: &str) -> String {
    let base = naming::variable_name(name);
    let words: Vec<&str> = suffix.split('_').collect();
    let said = (1..=words.len())
        .rev()
        .find(|&k| {
            let start = words[..k].join("_");
            base == start || base.ends_with(&format!("_{start}"))
        })
        .unwrap_or(0);
    let rest = words[said..].join("_");
    if rest.is_empty() {
        base
    } else {
        format!("{base}_{rest}")
    }
}

/// How a connection reads: "routes to", "delivers to". A function sends to a queue, as SQS says, and
/// publishes to a topic or a bus.
fn said(verb: Verb, to: Kind) -> &'static str {
    match verb {
        Verb::RoutesTo => "routes to",
        Verb::Invokes => "invokes",
        Verb::Reads => "reads",
        Verb::Writes => "writes",
        Verb::Publishes if to == Kind::SqsQueue => "sends to",
        Verb::Publishes => "publishes to",
        Verb::DeliversTo => "delivers to",
    }
}

/// What a function needs for one connection: an environment variable, and what its role may do.
struct Needs {
    variable: Option<Variable>,
    grant: Option<Grant>,
}

struct Variable {
    key: String,
    value: Val,
    /// What it refers to, for the README.
    says: String,
}

struct Grant {
    actions: Vec<&'static str>,
    resource: Val,
    /// What it applies to, for the README.
    on: String,
}

/// The plan of a design's code, and what the README explains about it.
struct Built {
    export: Export,
    /// Why each resource that wasn't drawn is there.
    why: BTreeMap<usize, String>,
    /// Function, actions, what they apply to.
    grants: Vec<(String, String, String)>,
    /// Function, variable, what it refers to.
    variables: Vec<(String, String, String)>,
    decisions: Vec<String>,
}

struct Builder<'a> {
    design: &'a Design,
    export: Export,
    /// Component id → its resource.
    at: HashMap<String, usize>,
    tf_taken: HashMap<String, BTreeSet<String>>,
    cfn_taken: BTreeSet<String>,
    why: BTreeMap<usize, String>,
    /// The reason given to the resources added from now on.
    reason: Option<String>,
}

impl Builder<'_> {
    fn add(&mut self, name: &str, type_name: &str, properties: Vec<(&str, Val)>) -> usize {
        let resource = type_name.rsplit("::").next().unwrap_or("Resource");
        let tf_type = naming::terraform_type(type_name).unwrap_or_default();
        let tf_name = naming::unique(
            naming::terraform_name(name, &naming::terraform_attribute(resource)),
            self.tf_taken.entry(tf_type.clone()).or_default(),
            "_",
        );
        let logical_id = naming::unique(naming::logical_id(name, resource), &mut self.cfn_taken, "");
        self.export.resources.push(Planned {
            node: NodeId(format!("design:{}:{name}", type_name)),
            name: name.to_string(),
            group: slug(&self.design.name),
            region: self.design.region.clone(),
            type_name: type_name.to_string(),
            identifier: String::new(),
            identifier_parts: Vec::new(),
            logical_id,
            tf_type,
            tf_name,
            in_terraform: naming::in_awscc(type_name),
            properties: properties.into_iter().map(|(k, v)| (k.to_string(), v)).collect(),
            ignore_changes: Vec::new(),
        });
        let i = self.export.resources.len() - 1;
        if let Some(r) = &self.reason {
            self.why.insert(i, r.clone());
        }
        i
    }

    fn reference(&self, target: usize, attr: Attr) -> Val {
        Val::Ref(Reference { target, attr, literal: self.export.resources[target].name.clone() })
    }

    fn arn(&self, target: usize) -> Val {
        self.reference(target, Attr::ReadOnly("Arn".into()))
    }

    /// `base`, or `base-2`, `base-3`… when a component drawn or a resource added has it, written any way.
    fn free_name(&self, base: &str) -> String {
        let taken = |n: &str| {
            let n = code_name(n);
            self.design.components.iter().any(|c| code_name(&c.name) == n) || self.export.resources.iter().any(|r| code_name(&r.name) == n)
        };
        if !taken(base) {
            return base.to_string();
        }
        (2..).map(|i| format!("{base}-{i}")).find(|n| !taken(n)).unwrap_or_default()
    }

    /// What a queue fails to deliver goes to a dead-letter queue of its own (its redrive policy).
    fn add_dead_letter_queue(&mut self, queue: usize, queue_name: &str) {
        let connection_reason =
            self.reason.replace(format!("What {queue_name} fails to deliver {MAX_RECEIVES} times is kept here for 14 days"));
        let name = self.free_name(&format!("{queue_name}-dlq"));
        let dlq = self.add(&name, "AWS::SQS::Queue", vec![("MessageRetentionPeriod", num(DLQ_RETENTION_SECONDS))]);
        self.reason = connection_reason;
        self.tag(dlq, &name);
        let target = self.arn(dlq);
        self.set(queue, "RedrivePolicy", obj(Shape::Json, vec![("deadLetterTargetArn", target), ("maxReceiveCount", num(MAX_RECEIVES))]));
    }

    fn set(&mut self, at: usize, property: &str, v: Val) {
        self.export.resources[at].properties.insert(property.to_string(), v);
    }

    /// The queue hides a message while any function it delivers to runs, so it isn't handed out twice.
    fn wait_out(&mut self, queue: usize, queue_id: &str) {
        let slowest = deliveries(self.design, queue_id)
            .into_iter()
            .filter_map(|id| self.design.components.iter().find(|c| c.id == id))
            .map(|c| c.settings.timeout_s())
            .max()
            .unwrap_or(TIMEOUT_SECONDS);
        self.set(queue, "VisibilityTimeout", num(VISIBILITY_TIMEOUTS * slowest));
    }

    /// How a component drawn is found in the account: AWS makes up most names, and sprawlr groups by `service`.
    fn tag(&mut self, at: usize, name: &str) {
        let tags = [("Name", name), ("service", self.design.name.as_str())];
        let value = if self.export.resources[at].type_name == "AWS::ApiGatewayV2::Api" {
            Val::Obj(Shape::Map, tags.iter().map(|(k, v)| (k.to_string(), s(v))).collect())
        } else {
            Val::List(tags.iter().map(|(k, v)| obj(Shape::Attrs, vec![("Key", s(k)), ("Value", s(v))])).collect())
        };
        self.set(at, "Tags", value);
    }

    /// What the code reports once deployed: how to reach a component, by the attribute that says it.
    fn report(&mut self, target: usize, name: &str, what: &str, says: &str, attr: Attr) {
        let label = format!("{name} {what}");
        let taken: BTreeSet<String> = self.export.outputs.iter().map(|o| o.tf_name.clone()).collect();
        let taken_ids: BTreeSet<String> = self.export.outputs.iter().map(|o| o.logical_id.to_ascii_lowercase()).collect();
        self.export.outputs.push(Output {
            tf_name: naming::unique(naming::terraform_name(&label, what), &mut taken.clone(), "_"),
            logical_id: naming::unique(naming::logical_id(&label, "Output"), &mut taken_ids.clone(), ""),
            description: format!("{says} {name}"),
            value: Reference { target, attr, literal: name.to_string() },
        });
    }

    /// A service may invoke the function, from this source only (no confused deputy).
    fn allow_invoke(&mut self, name: &str, function: usize, principal: &str, source: Val) {
        let fname = self.reference(function, Attr::Primary("FunctionName".into()));
        self.add(
            name,
            "AWS::Lambda::Permission",
            vec![("Action", s("lambda:InvokeFunction")), ("FunctionName", fname), ("Principal", s(principal)), ("SourceArn", source)],
        );
    }
}

/// The code a design implies. Resources come in the drawing's order, then what the connections
/// imply, so the same design gives the same files.
fn build(design: &Design, date: &str) -> Built {
    let export = Export {
        origin: Origin::Design { name: design.name.clone() },
        date: date.to_string(),
        default_region: design.region.clone(),
        resources: Vec::new(),
        inputs: Vec::new(),
        left_out: Vec::new(),
        outputs: Vec::new(),
    };
    let mut b = Builder {
        design,
        export,
        at: HashMap::new(),
        tf_taken: HashMap::new(),
        cfn_taken: BTreeSet::new(),
        why: BTreeMap::new(),
        reason: None,
    };
    let kind: HashMap<&str, Kind> = design.components.iter().map(|c| (c.id.as_str(), c.kind)).collect();

    // Each drawn component, and a role for each function.
    let mut roles: HashMap<String, usize> = HashMap::new();
    for c in &design.components {
        let i = match c.kind {
            Kind::HttpApi => b.add(&c.name, "AWS::ApiGatewayV2::Api", vec![("Name", s(&c.name)), ("ProtocolType", s("HTTP"))]),
            Kind::LambdaFunction => {
                b.reason = Some(format!("What {} may do: only what its connections need", c.name));
                let trust = obj(
                    Shape::Json,
                    vec![
                        ("Effect", s("Allow")),
                        ("Principal", obj(Shape::Json, vec![("Service", s("lambda.amazonaws.com"))])),
                        ("Action", s("sts:AssumeRole")),
                    ],
                );
                let role = b.add(
                    &format!("{}-role", c.name),
                    "AWS::IAM::Role",
                    vec![
                        ("AssumeRolePolicyDocument", policy(vec![trust])),
                        ("ManagedPolicyArns", Val::List(vec![s(&basic_logs(&design.region))])),
                    ],
                );
                b.reason = None;
                roles.insert(c.id.clone(), role);
                let arn = b.arn(role);
                b.add(
                    &c.name,
                    "AWS::Lambda::Function",
                    vec![
                        ("Runtime", s(c.settings.runtime())),
                        ("Handler", s("index.handler")),
                        ("MemorySize", num(c.settings.memory_mb())),
                        ("Timeout", num(c.settings.timeout_s())),
                        ("Code", Val::Package(c.name.clone())),
                        ("Role", arn),
                    ],
                )
            }
            // AWS names functions, queues, topics and tables, as it does buckets: two stacks of the
            // same design (dev and prod) never collide, and each finds the others in its variables.
            Kind::SqsQueue => b.add(&c.name, "AWS::SQS::Queue", vec![]),
            Kind::SnsTopic => b.add(&c.name, "AWS::SNS::Topic", vec![]),
            Kind::EventBus => b.add(&c.name, "AWS::Events::EventBus", vec![("Name", s(&c.name))]),
            Kind::DynamoTable => {
                let key = c.settings.key();
                let by: Vec<_> = std::iter::once((&key, "HASH")).chain(c.settings.sort_key.iter().map(|k| (k, "RANGE"))).collect();
                let attribute =
                    |k: &KeyAttribute, what, value: &str| obj(Shape::Attrs, vec![("AttributeName", s(&k.name)), (what, s(value))]);
                let table = b.add(
                    &c.name,
                    "AWS::DynamoDB::Table",
                    vec![
                        ("BillingMode", s("PAY_PER_REQUEST")),
                        ("AttributeDefinitions", Val::List(by.iter().map(|(k, _)| attribute(k, "AttributeType", &k.kind)).collect())),
                        ("KeySchema", Val::List(by.iter().map(|(k, role)| attribute(k, "KeyType", role)).collect())),
                    ],
                );
                if c.settings.recovery {
                    let on = obj(Shape::Attrs, vec![("PointInTimeRecoveryEnabled", Val::Bool(true))]);
                    b.set(table, "PointInTimeRecoverySpecification", on);
                }
                table
            }
            // Bucket names are global: AWS picks one, and the function finds it in its variable.
            Kind::S3Bucket => {
                let bucket = b.add(&c.name, "AWS::S3::Bucket", vec![]);
                if c.settings.recovery {
                    b.set(bucket, "VersioningConfiguration", obj(Shape::Attrs, vec![("Status", s("Enabled"))]));
                }
                bucket
            }
        };
        b.at.insert(c.id.clone(), i);
        b.tag(i, &c.name);
    }
    // The URLs first: what is opened once it is deployed.
    for c in design.components.iter().filter(|c| c.kind == Kind::HttpApi) {
        b.report(b.at[&c.id], &c.name, "url", "The URL of", Attr::ReadOnly("ApiEndpoint".into()));
    }
    for c in &design.components {
        let property = match c.kind {
            Kind::LambdaFunction => "FunctionName",
            Kind::DynamoTable => "TableName",
            Kind::S3Bucket => "BucketName",
            _ => continue,
        };
        b.report(b.at[&c.id], &c.name, "name", "The name AWS gave", Attr::Primary(property.into()));
    }

    // What each connection implies.
    let mut needs: BTreeMap<String, Vec<Needs>> = BTreeMap::new();
    // Queue id → the topics that deliver to it.
    let mut senders: BTreeMap<String, Vec<(String, Val)>> = BTreeMap::new();
    let (mut open_rules, mut narrow_rules) = (false, false);
    let mut dead_lettered: BTreeSet<String> = BTreeSet::new();
    for conn in &design.connections {
        let (Some(&from_kind), Some(&to_kind)) = (kind.get(conn.from.as_str()), kind.get(conn.to.as_str())) else { continue };
        if supported(from_kind, conn.verb, to_kind).is_err() {
            continue;
        }
        let from = b.at[&conn.from];
        let to = b.at[&conn.to];
        let (from_name, to_name) = (name_in(design, &conn.from), name_in(design, &conn.to));
        b.reason = Some(format!("{from_name} {} {to_name}", said(conn.verb, to_kind)));
        match (from_kind, conn.verb, to_kind) {
            (Kind::HttpApi, _, Kind::LambdaFunction) => {
                // Quick create: the API sends every route to the function.
                if !b.export.resources[from].properties.contains_key("Target") {
                    let arn = b.arn(to);
                    b.set(from, "Target", arn);
                }
                // This API, and no other, may invoke it.
                let account = Val::Account(Reference { target: to, attr: Attr::ReadOnly("Arn".into()), literal: to_name.clone() });
                let source = Val::Join(vec![
                    s("arn:"),
                    Val::Partition,
                    s(":execute-api:"),
                    Val::Region,
                    s(":"),
                    account,
                    s(":"),
                    b.reference(from, Attr::Primary("ApiId".into())),
                    s("/*"),
                ]);
                b.allow_invoke(&format!("{to_name}-from-{from_name}"), to, "apigateway.amazonaws.com", source);
            }
            (Kind::LambdaFunction, verb, _) => {
                let (suffix, value, actions, resource) = match (verb, to_kind) {
                    (Verb::Invokes, _) => {
                        ("FUNCTION", b.reference(to, Attr::Primary("FunctionName".into())), vec!["lambda:InvokeFunction"], b.arn(to))
                    }
                    (Verb::Reads, Kind::DynamoTable) => (
                        "TABLE",
                        b.reference(to, Attr::Primary("TableName".into())),
                        vec!["dynamodb:GetItem", "dynamodb:Query", "dynamodb:Scan", "dynamodb:BatchGetItem"],
                        b.arn(to),
                    ),
                    (Verb::Writes, Kind::DynamoTable) => (
                        "TABLE",
                        b.reference(to, Attr::Primary("TableName".into())),
                        vec!["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"],
                        b.arn(to),
                    ),
                    (Verb::Reads, Kind::S3Bucket) => (
                        "BUCKET",
                        b.reference(to, Attr::Primary("BucketName".into())),
                        vec!["s3:GetObject"],
                        Val::Join(vec![b.arn(to), s("/*")]),
                    ),
                    (Verb::Writes, Kind::S3Bucket) => (
                        "BUCKET",
                        b.reference(to, Attr::Primary("BucketName".into())),
                        vec!["s3:PutObject", "s3:DeleteObject"],
                        Val::Join(vec![b.arn(to), s("/*")]),
                    ),
                    (_, Kind::SqsQueue) => {
                        ("QUEUE_URL", b.reference(to, Attr::ReadOnly("QueueUrl".into())), vec!["sqs:SendMessage"], b.arn(to))
                    }
                    (_, Kind::SnsTopic) => (
                        "TOPIC_ARN",
                        b.reference(to, Attr::ReadOnly("TopicArn".into())),
                        vec!["sns:Publish"],
                        b.reference(to, Attr::ReadOnly("TopicArn".into())),
                    ),
                    _ => ("BUS", b.reference(to, Attr::Primary("Name".into())), vec!["events:PutEvents"], b.arn(to)),
                };
                let on = if to_kind == Kind::S3Bucket { format!("the objects in {to_name}") } else { to_name.clone() };
                let says = match design.components.iter().find(|c| c.id == conn.to) {
                    Some(table) if to_kind == Kind::DynamoTable => format!("{to_name}, {}", found_by(&table.settings)),
                    _ => to_name.clone(),
                };
                let list = needs.entry(conn.from.clone()).or_default();
                list.push(Needs {
                    variable: Some(Variable { key: variable(&to_name, suffix), value, says }),
                    grant: Some(Grant { actions, resource, on }),
                });
                // Rules take only the events of the functions drawn publishing to the bus.
                if to_kind == Kind::EventBus {
                    list.push(Needs {
                        variable: Some(Variable {
                            key: EVENT_SOURCE.into(),
                            value: s(&from_name),
                            says: "its own name: the `Source` of the events it publishes".into(),
                        }),
                        grant: None,
                    });
                }
            }
            (Kind::SqsQueue, _, _) => {
                if dead_lettered.insert(conn.from.clone()) {
                    b.add_dead_letter_queue(from, &from_name);
                    b.wait_out(from, &conn.from);
                }
                let (source, fname) = (b.arn(from), b.reference(to, Attr::Primary("FunctionName".into())));
                b.add(
                    &format!("{from_name}-to-{to_name}"),
                    "AWS::Lambda::EventSourceMapping",
                    vec![("EventSourceArn", source), ("FunctionName", fname), ("BatchSize", num(BATCH_SIZE))],
                );
                needs.entry(conn.to.clone()).or_default().push(Needs {
                    variable: None,
                    grant: Some(Grant {
                        actions: vec!["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"],
                        resource: b.arn(from),
                        on: from_name.clone(),
                    }),
                });
            }
            (Kind::SnsTopic, _, target) => {
                let topic = b.reference(from, Attr::ReadOnly("TopicArn".into()));
                let protocol = if target == Kind::LambdaFunction { "lambda" } else { "sqs" };
                let endpoint = b.arn(to);
                b.add(
                    &format!("{from_name}-to-{to_name}"),
                    "AWS::SNS::Subscription",
                    vec![("TopicArn", topic.clone()), ("Protocol", s(protocol)), ("Endpoint", endpoint)],
                );
                if target == Kind::LambdaFunction {
                    b.allow_invoke(&format!("{to_name}-from-{from_name}"), to, "sns.amazonaws.com", topic);
                } else {
                    senders.entry(conn.to.clone()).or_default().push((from_name.clone(), topic));
                }
            }
            (Kind::EventBus, _, _) => {
                // Only the events of the other functions drawn publishing here, so none comes
                // back to the one that published it; every event when none is drawn.
                let sources: Vec<Val> =
                    publishers_of(design, &conn.from).into_iter().filter(|p| *p != conn.to).map(|p| s(&name_in(design, p))).collect();
                let pattern = if sources.is_empty() {
                    open_rules = true;
                    obj(Shape::Json, vec![("source", Val::List(vec![obj(Shape::Json, vec![("prefix", s(""))])]))])
                } else {
                    narrow_rules = true;
                    obj(Shape::Json, vec![("source", Val::List(sources))])
                };
                let (bus, target) = (b.reference(from, Attr::Primary("Name".into())), b.arn(to));
                let rule = b.add(
                    &format!("{from_name}-to-{to_name}"),
                    "AWS::Events::Rule",
                    vec![
                        ("EventBusName", bus),
                        ("EventPattern", pattern),
                        ("State", s("ENABLED")),
                        ("Targets", Val::List(vec![obj(Shape::Attrs, vec![("Arn", target), ("Id", s(&to_name))])])),
                    ],
                );
                let rule_arn = b.arn(rule);
                b.allow_invoke(&format!("{to_name}-from-{from_name}"), to, "events.amazonaws.com", rule_arn);
            }
            _ => {}
        }
    }

    // A queue has one policy: it lets the topics that deliver to it, and only them, send to it.
    for (queue, topics) in &senders {
        let to = b.at[queue];
        let names: Vec<&str> = topics.iter().map(|(n, _)| n.as_str()).collect();
        let (verb, who) = if names.len() == 1 { ("delivers", "it") } else { ("deliver", "they") };
        b.reason = Some(format!("{} {verb} to {}: only {who} may send to it", names.join(" and "), name_in(design, queue)));
        let statements = topics
            .iter()
            .map(|(_, topic)| {
                obj(
                    Shape::Json,
                    vec![
                        ("Effect", s("Allow")),
                        ("Principal", obj(Shape::Json, vec![("Service", s("sns.amazonaws.com"))])),
                        ("Action", s("sqs:SendMessage")),
                        ("Resource", b.arn(to)),
                        ("Condition", obj(Shape::Json, vec![("ArnEquals", obj(Shape::Json, vec![("aws:SourceArn", topic.clone())]))])),
                    ],
                )
            })
            .collect();
        let queue_url = b.reference(to, Attr::ReadOnly("QueueUrl".into()));
        b.add(
            &format!("{}-policy", name_in(design, queue)),
            "AWS::SQS::QueueInlinePolicy",
            vec![("Queue", queue_url), ("PolicyDocument", policy(statements))],
        );
    }
    b.reason = None;

    // Each function's variables, and its role's statements: exactly what its connections need.
    let (mut grants, mut variables) = (Vec::new(), Vec::new());
    for c in design.components.iter().filter(|c| c.kind == Kind::LambdaFunction) {
        let Some(list) = needs.get(&c.id) else { continue };
        let mut vars: BTreeMap<String, Val> = BTreeMap::new();
        for v in list.iter().filter_map(|n| n.variable.as_ref()) {
            let mut key = v.key.clone();
            let mut n = 2;
            while vars.get(&key).is_some_and(|taken| *taken != v.value) {
                key = format!("{}_{n}", v.key);
                n += 1;
            }
            if vars.insert(key.clone(), v.value.clone()).is_none() {
                variables.push((c.name.clone(), key, v.says.clone()));
            }
        }
        if !vars.is_empty() {
            let f = b.at[&c.id];
            b.set(f, "Environment", Val::Obj(Shape::Attrs, BTreeMap::from([("Variables".to_string(), Val::Obj(Shape::Map, vars))])));
        }
        let statements: Vec<Val> = list
            .iter()
            .filter_map(|n| n.grant.as_ref())
            .map(|g| {
                grants.push((c.name.clone(), g.actions.join(", "), g.on.clone()));
                obj(
                    Shape::Json,
                    vec![
                        ("Effect", s("Allow")),
                        ("Action", Val::List(g.actions.iter().map(|a| s(a)).collect())),
                        ("Resource", g.resource.clone()),
                    ],
                )
            })
            .collect();
        if !statements.is_empty() {
            let role = roles[&c.id];
            let access = obj(Shape::Attrs, vec![("PolicyName", s(&format!("{}-access", c.name))), ("PolicyDocument", policy(statements))]);
            b.set(role, "Policies", Val::List(vec![access]));
        }
    }

    let decisions = decisions(design, &b.export, open_rules, narrow_rules);
    variables.sort();
    Built { export: b.export, why: b.why, grants, variables, decisions }
}

/// What the generator chose that the drawing doesn't say.
fn decisions(design: &Design, e: &Export, open_rules: bool, narrow_rules: bool) -> Vec<String> {
    let has = |t: &str| e.resources.iter().any(|r| r.type_name == t);
    let mut out = Vec::new();
    if has("AWS::Lambda::Function") {
        let unsaid = design.components.iter().any(|c| {
            c.kind == Kind::LambdaFunction
                && (c.settings.runtime.is_none() || c.settings.memory_mb.is_none() || c.settings.timeout_s.is_none())
        });
        if unsaid {
            let d = Settings::default();
            out.push(format!(
                "Where the drawing doesn't say, a function runs {} with {} MB of memory and a {}-second timeout.",
                d.runtime_said(),
                d.memory_mb(),
                d.timeout_s()
            ));
        }
    }
    if has("AWS::DynamoDB::Table") {
        if design.components.iter().any(|c| c.kind == Kind::DynamoTable && c.settings.key.is_none()) {
            out.push(format!("Where the drawing doesn't say, a table's key is {}.", Settings::default().key().said()));
        }
        out.push("Each table bills per request (on demand). To change its key later, AWS makes the table again, empty: settle it before the first deploy.".into());
    }
    if ["AWS::Lambda::Function", "AWS::SQS::Queue", "AWS::SNS::Topic", "AWS::DynamoDB::Table", "AWS::S3::Bucket"].iter().any(|t| has(t)) {
        out.push("AWS names each function, queue, topic, table and bucket, so the same code deploys twice in one account (dev and prod): functions find the others in their variables, and you find them by their `Name` and `service` tags or in the outputs.".into());
    }
    if has("AWS::Lambda::EventSourceMapping") {
        out.push(format!(
            "A queue hands its function up to {BATCH_SIZE} messages at a time: when the function fails, all of them are tried again."
        ));
        out.push(format!(
            "A queue's visibility timeout is six times its function's timeout, as AWS recommends, and its redrive policy moves a message to its own dead-letter queue after {MAX_RECEIVES} failed tries, where it is kept for 14 days."
        ));
    }
    if narrow_rules {
        out.push(format!("A rule takes only the events of the other functions drawn publishing to its bus: each sets `Source` to its `{EVENT_SOURCE}` variable."));
    }
    if open_rules {
        out.push("A rule on a bus no drawn function publishes to takes every event on it: narrow its `EventPattern` to what its function handles.".into());
    }
    if has("AWS::DynamoDB::Table") || has("AWS::S3::Bucket") {
        out.push("In CloudFormation, tables and buckets have `DeletionPolicy: Retain`: deleting the stack keeps them and their data. `terraform destroy` deletes them (a bucket only once it is empty).".into());
    }
    out
}

/// The README of a design's code: what was generated from what, what it allows, and how to deploy it.
fn readme(design: &Design, built: &Built) -> CodeFile {
    let e = &built.export;
    let mut s = format!("# Code for {}\n\n", design.name);
    let _ = writeln!(
        s,
        "Generated by sprawlr from a design ([design.json](design.json)): {} components drawn, {} resources in {}. Use the Terraform or the CloudFormation, not both.\n",
        design.components.len(),
        e.resources.len(),
        design.region
    );
    let functions: Vec<&Component> = design.components.iter().filter(|c| c.kind == Kind::LambdaFunction).collect();
    // First what whoever opens it came for: the commands.
    deploying(&mut s, design, e, &functions);
    let open = left_open(design, e);
    if !open.is_empty() {
        s.push_str("\n## Before you rely on it\n\n");
        for line in open {
            let _ = writeln!(s, "- {line}");
        }
    }
    s.push_str("\n## What the drawing became\n\n| Resource | Type | Why |\n|---|---|---|\n");
    for (i, r) in e.resources.iter().enumerate() {
        let _ = writeln!(s, "| {} | {} | {} |", r.name, r.type_name, built.why.get(&i).map_or("Drawn", String::as_str));
    }
    if let Some(first) = functions.first() {
        let _ = writeln!(
            s,
            "\nTerraform also makes a bucket for the functions' code, and an object in it for each (`terraform/code.tf`): its plan says {} to add.",
            e.resources.len() + 1 + functions.len()
        );
        let _ = write!(
            s,
            "\n## Your code\n\nEach function's code is in its own folder: `{}`, and so on. Each names what the function finds in its environment, and fails until you write it: one only an API calls answers 501, and any other raises an error, so a queue keeps its messages. Its first lines say how to add dependencies; the whole folder is deployed. Saving the code again into the same folder (the desktop app, `sprawlr design`) never replaces what you wrote there; a new .zip from the web demo has them as they started, so unzip it elsewhere and copy over what changed.\n\n",
            starter::path(&first.name, &first.settings)
        );
    }
    if !built.grants.is_empty() {
        s.push_str("## What each function may do\n\nEach may also write its own logs (`AWSLambdaBasicExecutionRole`), and nothing else: add to its role when its code needs more.\n\n| Function | Actions | On |\n|---|---|---|\n");
        for (function, actions, on) in &built.grants {
            let _ = writeln!(s, "| {function} | {actions} | {on} |");
        }
        s.push('\n');
    }
    if !built.variables.is_empty() {
        s.push_str("## What each function finds in its environment\n\n| Function | Variable | Refers to |\n|---|---|---|\n");
        for (function, key, says) in &built.variables {
            let _ = writeln!(s, "| {function} | `{key}` | {says} |");
        }
        s.push('\n');
    }
    s.push_str("## Decided for you\n\nThe drawing doesn't say these: change them in the code.\n\n");
    for d in &built.decisions {
        let _ = writeln!(s, "- {d}");
    }
    CodeFile { path: "README.md".into(), content: s }
}

/// How to deploy the design with each tool: the commands, then what they rely on.
fn deploying(s: &mut String, design: &Design, e: &Export, functions: &[&Component]) {
    let group = slug(&design.name);
    let region = &design.region;
    let uploads = if functions.is_empty() {
        ""
    } else {
        " It also uses the `aws` provider, only to upload each function's code: Cloud Control can't write S3 objects."
    };
    if let Some(first) = functions.first() {
        let _ = writeln!(
            s,
            "Write what each function does, in `{}` and the folders beside it: until then it only says that it isn't written.\n",
            starter::path(&first.name, &first.settings)
        );
    }
    let _ = write!(
        s,
        "## Deploy with Terraform\n\n```bash\nterraform -chdir=terraform init\nterraform -chdir=terraform apply\n```\n\nThe Terraform uses the `awscc` provider, not `aws`: it creates each resource through AWS Cloud Control with the same properties as the CloudFormation, so both say the same.{uploads}\n\n## Deploy with CloudFormation\n\n"
    );
    if functions.is_empty() {
        let _ = write!(
            s,
            "```bash\naws cloudformation deploy --stack-name {group} --template-file cloudformation/{group}.json --capabilities CAPABILITY_IAM --region {region}\n```\n"
        );
    } else {
        let _ = write!(
            s,
            "`aws cloudformation package` zips each function's folder and uploads it to a bucket of yours in {region}; deploy the template it writes.\n\n```bash\naws cloudformation package --template-file cloudformation/{group}.json --s3-bucket YOUR-BUCKET --use-json --output-template-file cloudformation/{group}.packaged.json --region {region}\naws cloudformation deploy --stack-name {group} --template-file cloudformation/{group}.packaged.json --capabilities CAPABILITY_IAM --region {region}\n```\n"
        );
    }
    if !e.outputs.is_empty() {
        s.push_str("\nOnce deployed, `terraform -chdir=terraform output` or the stack's Outputs say each API's URL and the name AWS gave each function, table and bucket.\n");
    }
    // The output's own name: another component's may have taken the one its name gives.
    let named = e.outputs.iter().find(|o| e.resources[o.value.target].type_name == "AWS::Lambda::Function");
    if let Some(Output { tf_name, logical_id, .. }) = named {
        let _ = write!(
            s,
            "\nTo follow what a function logs (with CloudFormation, its name is in the stack's Outputs, as `{logical_id}`):\n\n```bash\naws logs tail \"/aws/lambda/$(terraform -chdir=terraform output -raw {tf_name})\" --follow --region {region}\n```\n"
        );
    }
}

/// What the code leaves open that a service people use shouldn't: said before what was decided.
fn left_open(design: &Design, e: &Export) -> Vec<String> {
    let mut out = Vec::new();
    let open = called_by_anyone(design);
    if !open.is_empty() {
        let (it, its, functions) = if open.len() == 1 { ("it", "its", "function") } else { ("them", "their", "functions") };
        out.push(format!(
            "Anyone with the URL of {} can call {it}: check who calls in {its} {functions}, or add an authorizer.",
            listed(&open)
        ));
    }
    if e.resources.iter().any(|r| r.type_name == "AWS::Lambda::EventSourceMapping") {
        out.push("Nothing tells you when a message reaches a dead-letter queue: add a CloudWatch alarm on its `ApproximateNumberOfMessagesVisible`.".into());
    }
    let loose = loose(design);
    if !loose.is_empty() {
        let (is, it) = if loose.len() == 1 { ("isn't", "it") } else { ("aren't", "them") };
        out.push(format!("{} {is} connected to anything: the code creates {it}, and nothing uses {it}.", listed(&loose)));
    }
    let unheard = unheard(design);
    if !unheard.is_empty() {
        out.push(format!(
            "Nothing drawn takes what {} {}: until something does, it goes nowhere.",
            listed(&unheard),
            if unheard.len() == 1 { "gets" } else { "get" }
        ));
    }
    let slow = outlasting_an_api(design);
    if !slow.is_empty() {
        out.push(format!(
            "An API waits {API_WAITS_SECONDS} seconds at most: past that, whoever calls {} gets an error, whatever {} timeout.",
            listed(&slow),
            if slow.len() == 1 { "its" } else { "their" }
        ));
    }
    let let_go = told_once(design);
    if !let_go.is_empty() {
        out.push(format!(
            "What a topic or a bus delivers to {} is tried twice more when it fails, then lost: put a queue in between, or add an on-failure destination.",
            listed(&let_go)
        ));
    }
    let unprotected: Vec<String> = design
        .components
        .iter()
        .filter(|c| matches!(c.kind, Kind::DynamoTable | Kind::S3Bucket) && !c.settings.recovery)
        .map(|c| c.name.clone())
        .collect();
    if !unprotected.is_empty() {
        out.push(format!(
            "What is deleted or overwritten by mistake in {} is lost: turn on a table's point-in-time recovery or a bucket's versioning, in the drawing or here.",
            listed(&unprotected)
        ));
    }
    if design.components.iter().any(|c| c.kind == Kind::LambdaFunction) {
        out.push("What functions log is kept forever: set a retention on each `/aws/lambda/` log group once it exists.".into());
    }
    out
}

/// The functions a topic or a bus delivers to: Lambda takes those without anyone waiting, and lets go
/// of what keeps failing. A queue keeps it.
fn told_once(design: &Design) -> Vec<String> {
    let kind = |id: &str| design.components.iter().find(|c| c.id == id).map(|c| c.kind);
    design
        .components
        .iter()
        .filter(|c| c.kind == Kind::LambdaFunction)
        .filter(|c| {
            design
                .connections
                .iter()
                .any(|l| l.to == c.id && l.verb == Verb::DeliversTo && matches!(kind(&l.from), Some(Kind::SnsTopic | Kind::EventBus)))
        })
        .map(|c| c.name.clone())
        .collect()
}

/// The components nothing drawn connects to; one alone in the drawing has nothing to connect to.
fn loose(design: &Design) -> Vec<String> {
    let alone = |id: &str| !design.connections.iter().any(|l| l.from == id || l.to == id);
    let loose = design.components.iter().filter(|c| alone(&c.id)).map(|c| c.name.clone());
    if design.components.len() < 2 {
        Vec::new()
    } else {
        loose.collect()
    }
}

/// The queues, topics and buses something sends to and nothing drawn takes from.
fn unheard(design: &Design) -> Vec<String> {
    design
        .components
        .iter()
        .filter(|c| matches!(c.kind, Kind::SqsQueue | Kind::SnsTopic | Kind::EventBus))
        .filter(|c| design.connections.iter().any(|l| l.to == c.id) && !design.connections.iter().any(|l| l.from == c.id))
        .map(|c| c.name.clone())
        .collect()
}

/// API Gateway's own limit for an HTTP API: past it the caller gets an error, whatever the function goes on doing.
const API_WAITS_SECONDS: u64 = 30;

/// The functions an API routes to that may run past what it waits.
fn outlasting_an_api(design: &Design) -> Vec<String> {
    design
        .components
        .iter()
        .filter(|c| c.kind == Kind::LambdaFunction && c.settings.timeout_s() > API_WAITS_SECONDS)
        .filter(|c| design.connections.iter().any(|l| l.to == c.id && l.verb == Verb::RoutesTo))
        .map(|c| c.name.clone())
        .collect()
}

/// The APIs drawn that route to a function: open to the internet, with no authorization of their own.
fn called_by_anyone(design: &Design) -> Vec<String> {
    design
        .components
        .iter()
        .filter(|c| c.kind == Kind::HttpApi && design.connections.iter().any(|l| l.from == c.id && l.verb == Verb::RoutesTo))
        .map(|c| c.name.clone())
        .collect()
}

/// Every file of a design's code (the README, the design itself, the Terraform and the
/// CloudFormation), and its plan.
pub fn code(design: &Design, date: &str) -> (Vec<CodeFile>, Export) {
    let built = build(design, date);
    let mut files = vec![
        readme(design, &built),
        // The drawing is the source: with it, `sprawlr design` writes the code again.
        CodeFile { path: "design.json".into(), content: serde_json::to_string_pretty(design).unwrap_or_default() + "\n" },
    ];
    files.extend(terraform::files(&built.export));
    files.extend(cloudformation::files(&built.export));
    files.extend(design.components.iter().filter(|c| c.kind == Kind::LambdaFunction).map(|c| handler(design, c, &built)));
    (files, built.export)
}

/// A function's code to start from, with what it finds in its environment.
fn handler(design: &Design, c: &Component, built: &Built) -> CodeFile {
    let kind_of = |id: &str| design.components.iter().find(|x| x.id == id).map(|x| x.kind);
    let mut callers = design.connections.iter().filter(|l| l.to == c.id).peekable();
    let called = callers.peek().is_some();
    starter::file(&Starter {
        name: &c.name,
        settings: &c.settings,
        variables: built.variables.iter().filter(|(f, _, _)| *f == c.name).map(|(_, key, says)| (key.as_str(), says.as_str())).collect(),
        answers_an_api: called && callers.all(|l| kind_of(&l.from) == Some(Kind::HttpApi)),
    })
}

/// The code a drawing implies, checked first: what to change when it can't be written. What the
/// desktop app, the CLI and the web demo's generator all call.
pub fn write(design: &Design, date: &str) -> Result<(Vec<CodeFile>, crate::Summary), String> {
    check(design)?;
    let (files, export) = code(design, date);
    Ok((files, crate::summary(&export)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(id: &str, kind: Kind) -> Component {
        Component { id: id.into(), kind, name: id.into(), settings: Settings::default() }
    }
    fn link(from: &str, verb: Verb, to: &str) -> Connection {
        Connection { from: from.into(), to: to.into(), verb }
    }
    #[test]
    fn write_checks_the_drawing_before_writing_its_code() {
        let (files, summary) = write(&orders(), "2026-12-15").unwrap();
        assert!(files.iter().any(|f| f.path == "README.md"));
        assert!(summary.resources > 0);
        let mut broken = orders();
        broken.connections.push(link("nope", Verb::Invokes, "nope"));
        assert!(write(&broken, "2026-12-15").is_err());
    }

    #[test]
    fn aws_names_what_would_collide_so_the_design_deploys_twice_in_one_account() {
        let e = plan_design(&orders(), "x");
        for (name, property) in [
            ("create-order", "FunctionName"),
            ("orders", "TableName"),
            ("emails", "QueueName"),
            ("emails-dlq", "QueueName"),
            ("order-events", "TopicName"),
        ] {
            assert!(!find(&e, name).properties.contains_key(property), "{name} sets {property}");
        }
    }

    #[test]
    fn the_same_design_writes_the_same_files_any_day() {
        assert_eq!(files(&orders(), "2026-11-28"), files(&orders(), "2027-01-01"));
    }

    #[test]
    fn the_api_may_invoke_its_function_in_the_region_the_stack_is_deployed_to() {
        let cfn = file(&files(&orders(), "x"), "cloudformation/orders.json").to_string();
        assert!(cfn.contains(r#"{"Ref":"AWS::Region"}"#) || cfn.contains(r#""Ref": "AWS::Region""#), "{cfn}");
        assert!(!cfn.contains("execute-api:us-east-1"));
        assert!(cfn.contains("AWS::Partition"), "the partition follows the region it is deployed to");
        let tf = file(&files(&orders(), "x"), "terraform/orders.tf").to_string();
        assert!(tf.contains("\"arn:aws:execute-api:us-east-1:${split("), "{tf}");
    }

    #[test]
    fn each_function_has_its_own_code_folder_to_write_in() {
        let f = files(&orders(), "x");
        let api = file(&f, "functions/create-order/index.mjs");
        assert!(api.contains("export const handler = async (event)"), "{api}");
        assert!(api.contains("ORDERS_TABLE: orders"), "it names what it finds in its environment: {api}");
        assert!(api.contains("statusCode"), "an API's function answers the caller: {api}");
        assert!(!api.contains("200"), "it never says it did what isn't written: {api}");
        let worker = file(&f, "functions/send-email/index.mjs");
        assert!(!worker.contains("statusCode"), "a queue's function answers no one: {worker}");
        assert!(f.iter().find(|c| c.path == "functions/send-email/index.mjs").unwrap().is_starter());
        assert!(!f.iter().find(|c| c.path == "README.md").unwrap().is_starter());
    }

    #[test]
    fn cloudformation_packages_each_function_from_its_folder() {
        let cfn: serde_json::Value = serde_json::from_str(file(&files(&orders(), "x"), "cloudformation/orders.json")).unwrap();
        assert_eq!(cfn["Resources"]["CreateOrder"]["Properties"]["Code"], "../functions/create-order");
    }

    #[test]
    fn terraform_zips_each_function_and_uploads_it_where_the_function_reads_it() {
        let f = files(&orders(), "x");
        let tf = file(&f, "terraform/orders.tf");
        assert!(tf.contains("s3_bucket = aws_s3_object.create_order.bucket"), "{tf}");
        assert!(tf.contains("s3_key    = aws_s3_object.create_order.key"), "{tf}");
        let code = file(&f, "terraform/code.tf");
        assert!(code.contains("data \"archive_file\" \"create_order\""), "{code}");
        assert!(code.contains("source_dir       = \"${path.module}/../functions/create-order\""), "{code}");
        assert!(
            code.contains("key    = \"create-order/${data.archive_file.create_order.output_md5}.zip\""),
            "a change to the code deploys again: {code}"
        );
        assert!(code.contains("resource \"awscc_s3_bucket\" \"function_code\""), "{code}");
        let providers = file(&f, "terraform/providers.tf");
        assert!(providers.contains("hashicorp/aws\"") && providers.contains("hashicorp/archive"), "{providers}");
        assert!(providers.contains("provider \"aws\" {\n  region = \"us-east-1\"\n}"), "{providers}");
    }

    #[test]
    fn a_function_runs_as_the_drawing_says() {
        let mut d = orders();
        d.components[1].settings =
            Settings { runtime: Some("python3.13".into()), memory_mb: Some(512), timeout_s: Some(60), ..Default::default() };
        let e = plan_design(&d, "x");
        let p = &find(&e, "create-order").properties;
        assert_eq!((&p["Runtime"], &p["MemorySize"], &p["Timeout"]), (&s("python3.13"), &num(512), &num(60)));
        let f = files(&d, "x");
        assert!(file(&f, "functions/create-order/index.py").contains("def handler"));
        assert!(file(&f, "README.md").contains("functions/create-order/index.py"));
        let p = &find(&e, "send-email").properties;
        assert_eq!((&p["Runtime"], &p["MemorySize"], &p["Timeout"]), (&s("nodejs24.x"), &num(128), &num(10)));
    }

    #[test]
    fn a_function_fed_by_a_queue_too_fails_rather_than_answer() {
        let mut d = orders();
        d.connections.push(link("emails", Verb::DeliversTo, "create-order"));
        let f = files(&d, "x");
        assert!(file(&f, "functions/create-order/index.mjs").contains("throw new Error"), "an answer would take the message as done");
    }

    #[test]
    fn a_table_or_a_bucket_keeps_its_past_when_the_drawing_says() {
        let mut d = orders();
        d.components.push(c("receipts", Kind::S3Bucket));
        let e = plan_design(&d, "x");
        assert!(!find(&e, "orders").properties.contains_key("PointInTimeRecoverySpecification"));
        assert!(file(&files(&d, "x"), "README.md").contains("by mistake in orders and receipts is lost"));
        for c in d.components.iter_mut().filter(|c| matches!(c.kind, Kind::DynamoTable | Kind::S3Bucket)) {
            c.settings.recovery = true;
        }
        let e = plan_design(&d, "x");
        assert!(find(&e, "orders").properties.contains_key("PointInTimeRecoverySpecification"));
        assert!(find(&e, "receipts").properties.contains_key("VersioningConfiguration"));
        assert!(!file(&files(&d, "x"), "README.md").contains("by mistake"));
    }

    #[test]
    fn what_is_deployed_is_found_by_the_name_drawn() {
        let f = files(&orders(), "x");
        let t: serde_json::Value = serde_json::from_str(file(&f, "cloudformation/orders.json")).unwrap();
        let tags = serde_json::json!([{ "Key": "Name", "Value": "create-order" }, { "Key": "service", "Value": "orders" }]);
        assert_eq!(t["Resources"]["CreateOrder"]["Properties"]["Tags"], tags);
        assert_eq!(t["Resources"]["OrdersApi"]["Properties"]["Tags"], serde_json::json!({ "Name": "orders-api", "service": "orders" }));
        assert_eq!(t["Resources"]["EmailsDlq"]["Properties"]["Tags"][0]["Value"], "emails-dlq");
        assert_eq!(t["Outputs"]["CreateOrderName"]["Value"], serde_json::json!({ "Ref": "CreateOrder" }));
        let outputs = file(&f, "terraform/outputs.tf");
        assert!(outputs.contains("output \"create_order_name\" {"), "{outputs}");
        assert!(outputs.contains("value       = awscc_lambda_function.create_order.function_name"), "{outputs}");
        assert!(outputs.find("orders_api_url") < outputs.find("create_order_name"), "the URL first");
        assert!(file(&f, "README.md").contains("output -raw create_order_name"));
    }

    #[test]
    fn the_readme_says_an_api_is_open_to_anyone() {
        assert!(file(&files(&orders(), "x"), "README.md").contains("Anyone with the URL of orders-api can call it"));
        let mut d = orders();
        d.connections.retain(|l| l.from != "orders-api");
        assert!(!file(&files(&d, "x"), "README.md").contains("Anyone with the URL"), "it answers no one yet");
    }

    #[test]
    fn a_design_without_functions_needs_no_code_to_upload() {
        let d = Design {
            name: "store".into(),
            region: "us-east-1".into(),
            components: vec![c("orders", Kind::DynamoTable), c("jobs", Kind::SqsQueue)],
            connections: vec![],
        };
        let f = files(&d, "x");
        assert!(!f.iter().any(|x| x.path == "terraform/code.tf" || x.path == "terraform/.gitignore" || x.is_starter()));
        let providers = file(&f, "terraform/providers.tf");
        assert!(!providers.contains("hashicorp/aws\"") && !providers.contains("archive"), "{providers}");
    }

    #[test]
    fn the_zips_are_the_same_on_every_machine_and_kept_out_of_git() {
        let f = files(&orders(), "x");
        assert!(file(&f, "terraform/code.tf").contains("output_file_mode = \"0644\""));
        assert_eq!(file(&f, "terraform/.gitignore"), ".build/\n");
    }

    #[test]
    fn the_readme_says_how_to_package_the_code_before_deploying_it() {
        let readme = file(&files(&orders(), "x"), "README.md").to_string();
        // It opens on the commands; what was generated and why comes after.
        let at = |s: &str| readme.find(s).unwrap_or_else(|| panic!("no {s}: {readme}"));
        assert!(
            at("terraform apply") < at("aws cloudformation deploy") && at("aws cloudformation deploy") < at("## What the drawing became")
        );
        assert!(at("terraform init") < 900, "{}", at("terraform init"));
        assert!(readme.contains("aws cloudformation package"), "{readme}");
        assert!(readme.contains("functions/create-order/index.mjs"), "{readme}");
    }

    fn orders() -> Design {
        Design {
            name: "orders".into(),
            region: "us-east-1".into(),
            components: vec![
                c("orders-api", Kind::HttpApi),
                c("create-order", Kind::LambdaFunction),
                c("orders", Kind::DynamoTable),
                c("order-events", Kind::SnsTopic),
                c("emails", Kind::SqsQueue),
                c("send-email", Kind::LambdaFunction),
            ],
            connections: vec![
                link("orders-api", Verb::RoutesTo, "create-order"),
                link("create-order", Verb::Writes, "orders"),
                link("create-order", Verb::Publishes, "order-events"),
                link("order-events", Verb::DeliversTo, "emails"),
                link("emails", Verb::DeliversTo, "send-email"),
            ],
        }
    }
    fn plan_design(d: &Design, date: &str) -> Export {
        build(d, date).export
    }
    fn files(d: &Design, date: &str) -> Vec<CodeFile> {
        code(d, date).0
    }
    fn find<'a>(e: &'a Export, name: &str) -> &'a Planned {
        e.resources.iter().find(|r| r.name == name).unwrap_or_else(|| panic!("no {name}"))
    }
    fn file<'a>(files: &'a [CodeFile], path: &str) -> &'a str {
        &files.iter().find(|f| f.path == path).unwrap_or_else(|| panic!("no {path}")).content
    }
    fn statements(e: &Export, role: &str) -> Vec<BTreeMap<String, Val>> {
        let Val::List(policies) = &find(e, role).properties["Policies"] else { panic!() };
        let Val::Obj(_, policy) = &policies[0] else { panic!() };
        let Val::Obj(Shape::Json, doc) = &policy["PolicyDocument"] else { panic!() };
        let Val::List(list) = &doc["Statement"] else { panic!() };
        list.iter().map(|x| if let Val::Obj(_, m) = x { m.clone() } else { panic!() }).collect()
    }
    /// A function that publishes to a bus another function takes events from.
    fn with_bus() -> Design {
        let mut d = orders();
        d.components.extend([c("orders-bus", Kind::EventBus), c("audit", Kind::LambdaFunction)]);
        d.connections.extend([link("create-order", Verb::Publishes, "orders-bus"), link("orders-bus", Verb::DeliversTo, "audit")]);
        d
    }

    #[test]
    fn a_function_sends_to_a_queue_and_publishes_to_a_topic_as_aws_says() {
        assert_eq!(said(Verb::Publishes, Kind::SqsQueue), "sends to");
        assert_eq!(said(Verb::Publishes, Kind::SnsTopic), "publishes to");
        assert_eq!(said(Verb::Publishes, Kind::EventBus), "publishes to");
    }

    #[test]
    fn a_function_may_do_exactly_what_its_connections_need() {
        let e = plan_design(&orders(), "2026-11-28");
        let list = statements(&e, "create-order-role");
        assert_eq!(list.len(), 2, "one statement per connection");
        assert_eq!(
            list[0]["Action"],
            Val::List(["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"].map(s).to_vec())
        );
        assert!(matches!(&list[0]["Resource"], Val::Ref(Reference { attr: Attr::ReadOnly(p), .. }) if p == "Arn"));
        assert_eq!(find(&e, "create-order-role").properties["ManagedPolicyArns"], Val::List(vec![s(&basic_logs("us-east-1"))]));
    }

    #[test]
    fn the_managed_policy_is_in_the_partition_of_the_region() {
        let mut d = orders();
        d.region = "us-gov-west-1".into();
        assert_eq!(check(&d), Ok(()));
        let e = plan_design(&d, "x");
        assert_eq!(
            find(&e, "create-order-role").properties["ManagedPolicyArns"],
            Val::List(vec![s("arn:aws-us-gov:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole")])
        );
    }

    #[test]
    fn a_function_finds_what_it_talks_to_in_its_environment() {
        let e = plan_design(&orders(), "2026-11-28");
        let Val::Obj(_, env) = &find(&e, "create-order").properties["Environment"] else { panic!() };
        let Val::Obj(Shape::Map, vars) = &env["Variables"] else { panic!() };
        assert_eq!(vars.keys().collect::<Vec<_>>(), ["ORDERS_TABLE", "ORDER_EVENTS_TOPIC_ARN"]);
        assert!(matches!(&vars["ORDERS_TABLE"], Val::Ref(Reference { attr: Attr::Primary(p), .. }) if p == "TableName"));
    }

    #[test]
    fn an_api_routes_to_its_function_and_only_that_api_may_invoke_it() {
        let e = plan_design(&orders(), "2026-11-28");
        assert!(matches!(&find(&e, "orders-api").properties["Target"], Val::Ref(_)));
        assert_eq!(find(&e, "create-order-from-orders-api").properties["Principal"], s("apigateway.amazonaws.com"));
        let f = files(&orders(), "2026-11-28");
        assert!(file(&f, "terraform/orders.tf").contains(
            "source_arn    = \"arn:aws:execute-api:us-east-1:${split(\":\", awscc_lambda_function.create_order.arn)[4]}:${awscc_apigatewayv2_api.orders_api.api_id}/*\""
        ));
        assert!(file(&f, "cloudformation/orders.json").contains("\"AWS::AccountId\""));
    }

    #[test]
    fn every_service_may_invoke_a_function_only_from_its_own_source() {
        let e = plan_design(&with_bus(), "x");
        let permissions: Vec<&Planned> = e.resources.iter().filter(|r| r.type_name == "AWS::Lambda::Permission").collect();
        assert_eq!(permissions.len(), 2, "the API's and the rule's");
        assert!(
            permissions.iter().all(|p| p.properties.contains_key("SourceArn")),
            "a permission without a source lets any account's service in"
        );
        let mut d = with_bus();
        d.connections.push(link("order-events", Verb::DeliversTo, "audit"));
        let e = plan_design(&d, "x");
        assert!(matches!(&find(&e, "audit-from-order-events").properties["SourceArn"], Val::Ref(r) if r.literal == "order-events"));
    }

    #[test]
    fn a_rule_takes_only_the_events_of_the_other_functions_publishing_to_its_bus() {
        let e = plan_design(&with_bus(), "x");
        let Val::Obj(_, pattern) = &find(&e, "orders-bus-to-audit").properties["EventPattern"] else { panic!() };
        assert_eq!(pattern["source"], Val::List(vec![s("create-order")]));
        let Val::Obj(_, env) = &find(&e, "create-order").properties["Environment"] else { panic!() };
        let Val::Obj(_, vars) = &env["Variables"] else { panic!() };
        assert_eq!(vars["EVENT_SOURCE"], s("create-order"));
    }

    #[test]
    fn a_function_alone_on_a_bus_that_delivers_to_it_is_refused() {
        let mut d = with_bus();
        d.connections.push(link("audit", Verb::Publishes, "orders-bus"));
        assert_eq!(check(&d), Ok(()), "audit takes create-order's events, not its own");
        let mut d = orders();
        d.components.push(c("orders-bus", Kind::EventBus));
        d.connections.extend([link("create-order", Verb::Publishes, "orders-bus"), link("orders-bus", Verb::DeliversTo, "create-order")]);
        assert!(check(&d).unwrap_err().contains("again and again"));
    }

    #[test]
    fn a_variable_does_not_repeat_what_the_name_already_says() {
        assert_eq!(variable("orders-table", "TABLE"), "ORDERS_TABLE");
        assert_eq!(variable("emails-queue", "QUEUE_URL"), "EMAILS_QUEUE_URL");
        assert_eq!(variable("orders-bus", "BUS"), "ORDERS_BUS");
        assert_eq!(variable("order-events", "TOPIC_ARN"), "ORDER_EVENTS_TOPIC_ARN");
        assert_eq!(variable("InvoicesTable", "TABLE"), "INVOICES_TABLE", "a CDK name reads as the words it is made of");
    }

    #[test]
    fn two_things_a_function_talks_to_never_share_a_variable() {
        let mut d = orders();
        d.components.push(c("orders-table", Kind::DynamoTable));
        d.connections.push(link("create-order", Verb::Reads, "orders-table"));
        d.connections.push(link("create-order", Verb::Reads, "orders"));
        let e = plan_design(&d, "x");
        let Val::Obj(_, env) = &find(&e, "create-order").properties["Environment"] else { panic!() };
        let Val::Obj(_, vars) = &env["Variables"] else { panic!() };
        assert_eq!(vars.keys().collect::<Vec<_>>(), ["ORDERS_TABLE", "ORDERS_TABLE_2", "ORDER_EVENTS_TOPIC_ARN"]);
    }

    #[test]
    fn a_queue_delivers_to_its_function_through_a_mapping_and_the_rights_to_read_it() {
        let e = plan_design(&orders(), "2026-11-28");
        assert_eq!(find(&e, "emails-to-send-email").type_name, "AWS::Lambda::EventSourceMapping");
        let list = statements(&e, "send-email-role");
        assert_eq!(list[0]["Action"], Val::List(["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"].map(s).to_vec()));
    }

    #[test]
    fn a_queue_that_delivers_to_a_function_keeps_what_fails_and_waits_out_the_function() {
        let e = plan_design(&orders(), "2026-11-28");
        let queue = &find(&e, "emails").properties;
        // AWS: at least six times the function's timeout, so a message isn't handed out again mid-run.
        assert_eq!(queue["VisibilityTimeout"], num(6 * TIMEOUT_SECONDS));
        let mut slow = orders();
        slow.components.iter_mut().find(|c| c.name == "send-email").unwrap().settings.timeout_s = Some(120);
        assert_eq!(find(&plan_design(&slow, "x"), "emails").properties["VisibilityTimeout"], num(720), "it follows its function's");
        let Val::Obj(Shape::Json, redrive) = &queue["RedrivePolicy"] else { panic!("{:?}", queue.get("RedrivePolicy")) };
        assert_eq!(redrive["maxReceiveCount"], num(5));
        let dlq = e.resources.iter().position(|r| r.name == "emails-dlq").expect("a dead-letter queue");
        assert_eq!(e.resources[dlq].type_name, "AWS::SQS::Queue");
        // A standard queue counts a message's age from when it was first sent: the longest AWS keeps it.
        assert_eq!(e.resources[dlq].properties["MessageRetentionPeriod"], num(14 * 24 * 60 * 60));
        assert!(matches!(&redrive["deadLetterTargetArn"], Val::Ref(r) if r.target == dlq));
        // A queue nothing takes from has nothing to retry.
        let mut d = orders();
        d.connections.retain(|l| l.from != "emails");
        let quiet = plan_design(&d, "2026-11-28");
        assert!(!find(&quiet, "emails").properties.contains_key("RedrivePolicy"));
        assert!(quiet.resources.iter().all(|r| r.name != "emails-dlq"));
        let readme = file(&files(&orders(), "2026-11-28"), "README.md").to_string();
        assert!(readme.contains("dead-letter queue"), "{readme}");
        assert!(readme.contains("uses the `awscc` provider, not `aws`"), "{readme}");
    }

    #[test]
    fn a_dead_letter_queue_never_takes_a_name_drawn() {
        let mut d = orders();
        d.components.push(c("emails-dlq", Kind::SqsQueue));
        let e = plan_design(&d, "2026-11-28");
        assert_eq!(e.resources.iter().filter(|r| r.type_name == "AWS::SQS::Queue" && r.name.starts_with("emails-dlq")).count(), 2);
        assert!(e.resources.iter().any(|r| r.name == "emails-dlq-2"));
        // Written another way, it would still be the same name in the code.
        let mut d = orders();
        d.components.push(c("Emails_DLQ", Kind::SqsQueue));
        assert!(plan_design(&d, "2026-11-28").resources.iter().any(|r| r.name == "emails-dlq-2"));
    }

    #[test]
    fn a_queue_that_delivers_to_two_functions_keeps_what_fails_in_one_dead_letter_queue() {
        let mut d = orders();
        d.components.push(c("log-email", Kind::LambdaFunction));
        d.connections.push(link("emails", Verb::DeliversTo, "log-email"));
        let e = plan_design(&d, "2026-11-28");
        let dlqs: Vec<usize> = e.resources.iter().enumerate().filter(|(_, r)| r.name.starts_with("emails-dlq")).map(|(i, _)| i).collect();
        assert_eq!(dlqs.iter().map(|&i| e.resources[i].name.as_str()).collect::<Vec<_>>(), vec!["emails-dlq"]);
        let Val::Obj(Shape::Json, redrive) = &find(&e, "emails").properties["RedrivePolicy"] else { panic!() };
        assert!(matches!(&redrive["deadLetterTargetArn"], Val::Ref(r) if r.target == dlqs[0]));
    }

    #[test]
    fn a_topic_delivers_to_a_queue_that_lets_only_that_topic_in() {
        let e = plan_design(&orders(), "2026-11-28");
        assert_eq!(find(&e, "order-events-to-emails").properties["Protocol"], s("sqs"));
        assert_eq!(find(&e, "emails-policy").type_name, "AWS::SQS::QueueInlinePolicy");
    }

    #[test]
    fn a_queue_two_topics_deliver_to_has_one_policy_that_lets_both_in() {
        let mut d = orders();
        d.components.push(c("refunds", Kind::SnsTopic));
        d.connections.push(link("refunds", Verb::DeliversTo, "emails"));
        let e = plan_design(&d, "x");
        let policies: Vec<&Planned> = e.resources.iter().filter(|r| r.type_name == "AWS::SQS::QueueInlinePolicy").collect();
        assert_eq!(policies.len(), 1, "a queue has one policy: two would overwrite each other");
        let Val::Obj(_, doc) = &policies[0].properties["PolicyDocument"] else { panic!() };
        let Val::List(statements) = &doc["Statement"] else { panic!() };
        assert_eq!(statements.len(), 2);
    }

    #[test]
    fn a_table_has_the_key_drawn_and_its_functions_are_told() {
        let mut d = orders();
        let key = |name: &str, kind: &str| Some(KeyAttribute { name: name.into(), kind: kind.into() });
        let table = d.components.iter_mut().find(|c| c.kind == Kind::DynamoTable).unwrap();
        table.settings.key = key("customerId", "S");
        table.settings.sort_key = key("placedAt", "N");
        let written = files(&d, "x");
        let file = |end: &str| file(&written, end);

        let tf = file("terraform/orders.tf");
        for line in ["\"AttributeName\" = \"customerId\"", "\"KeyType\"       = \"RANGE\"", "attribute_type = \"N\""] {
            assert!(tf.contains(line), "{line} in {tf}");
        }
        let cfn = file("cloudformation/orders.json");
        assert!(cfn.contains("\"KeyType\": \"RANGE\"") && cfn.contains("\"AttributeName\": \"placedAt\""), "{cfn}");
        assert!(file("functions/create-order/index.mjs").contains("ORDERS_TABLE: orders, by its key `customerId` and `placedAt`"));
        let readme = file("README.md");
        assert!(!readme.contains("a table's key is"), "nothing was decided for the person: {readme}");
        assert!(readme.contains("settle it before the first deploy"));
    }

    #[test]
    fn what_a_function_gets_unsaid_is_what_the_panel_shows() {
        #[derive(Deserialize)]
        struct Defaults {
            runtimes: Vec<(String, String)>,
            memory_mb: u64,
            timeout_s: u64,
            key: String,
        }
        let shown: Defaults = serde_json::from_str(include_str!("../tests/design-settings.json")).unwrap();
        let settings = Settings::default();
        assert_eq!((settings.memory_mb(), settings.timeout_s()), (shown.memory_mb, shown.timeout_s));
        assert_eq!(settings.key().name, shown.key);
        let offered: Vec<(&str, &str)> = shown.runtimes.iter().map(|(id, said)| (id.as_str(), said.as_str())).collect();
        assert_eq!(offered, crate::settings::RUNTIMES);
    }

    /// The cases `app/src/domain/design.test.ts` answers too, so the panel and the generator agree.
    #[derive(Deserialize)]
    struct Case {
        why: String,
        design: Design,
        error: Option<String>,
    }

    #[test]
    fn the_checks_the_panel_mirrors_give_the_same_answers() {
        let cases: Vec<Case> = serde_json::from_str(include_str!("../tests/design-checks.json")).unwrap();
        assert!(cases.len() > 10);
        for case in cases {
            assert_eq!(check(&case.design).err(), case.error, "{}", case.why);
        }
    }

    #[test]
    fn connections_it_cannot_write_are_left_out_of_the_code() {
        assert!(supported(Kind::DynamoTable, Verb::Writes, Kind::LambdaFunction).is_err());
        assert!(supported(Kind::LambdaFunction, Verb::Writes, Kind::DynamoTable).is_ok());
        let mut d = orders();
        d.connections.push(link("orders", Verb::Writes, "create-order"));
        assert_eq!(plan_design(&d, "x").resources.len(), plan_design(&orders(), "x").resources.len());
    }

    #[test]
    fn the_files_say_how_to_deploy_keep_the_drawing_and_import_nothing() {
        let f = files(&orders(), "2026-11-28");
        let paths: Vec<&str> = f.iter().map(|x| x.path.as_str()).collect();
        assert!(paths.contains(&"terraform/orders.tf") && paths.contains(&"cloudformation/orders.json"));
        assert!(!paths.iter().any(|p| p.contains("import")), "a design creates resources: nothing to import");
        let kept: Design = serde_json::from_str(file(&f, "design.json")).unwrap();
        assert_eq!(kept, orders());
        let readme = file(&f, "README.md");
        assert!(readme.contains("terraform apply"));
        assert!(readme.contains("| emails-to-send-email | AWS::Lambda::EventSourceMapping | emails delivers to send-email |"), "{readme}");
        assert!(
            readme.contains("| emails-policy | AWS::SQS::QueueInlinePolicy | order-events delivers to emails: only it may send to it |"),
            "{readme}"
        );
        assert!(readme.contains("| create-order | `ORDERS_TABLE` | orders, by its key `id` |"), "{readme}");
        let tf = file(&f, "terraform/orders.tf");
        assert!(tf.contains("resource \"awscc_lambda_function\" \"create_order\""));
        assert!(tf.contains("awscc_dynamodb_table.orders.arn"));
        let cfn = file(&f, "cloudformation/orders.json");
        assert!(cfn.contains("\"Fn::GetAtt\""));
        assert!(cfn.contains("written by sprawlr from a design."));
    }

    #[test]
    fn a_bucket_arn_for_its_objects_is_joined_in_both_formats() {
        let d = Design {
            name: "uploads".into(),
            region: "eu-west-1".into(),
            components: vec![c("resize", Kind::LambdaFunction), c("images", Kind::S3Bucket)],
            connections: vec![link("resize", Verb::Writes, "images")],
        };
        let f = files(&d, "2026-11-28");
        assert!(file(&f, "terraform/uploads.tf").contains("\"${awscc_s3_bucket.images.arn}/*\""));
        assert!(file(&f, "cloudformation/uploads.json").contains("\"Fn::Join\""));
    }

    #[test]
    fn the_readme_says_what_each_function_may_do_and_what_was_decided_for_the_person() {
        let f = files(&orders(), "x");
        let readme = file(&f, "README.md");
        assert!(
            readme.contains(
                "| create-order | dynamodb:PutItem, dynamodb:UpdateItem, dynamodb:DeleteItem, dynamodb:BatchWriteItem | orders |"
            ),
            "{readme}"
        );
        assert!(readme.contains("| send-email | sqs:ReceiveMessage, sqs:DeleteMessage, sqs:GetQueueAttributes | emails |"), "{readme}");
        assert!(readme.contains("## Decided for you"));
        assert!(readme.contains("a table's key is `id`, a string"));
        assert!(readme.contains("its plan says 16 to add"), "13 drawn or needed, a bucket and 2 objects for the code: {readme}");
        assert!(!readme.contains("EventPattern"), "no bus in this design: nothing to say about rules");
        let with_bus = files(&with_bus(), "x");
        assert!(file(&with_bus, "README.md").contains("| create-order | `EVENT_SOURCE` | its own name"));
    }

    #[test]
    fn the_readme_warns_of_what_a_topic_or_a_bus_lets_go_and_not_of_what_a_queue_keeps() {
        let lost = "is tried twice more when it fails, then lost";
        assert!(!file(&files(&orders(), "x"), "README.md").contains(lost), "order-events delivers to a queue");
        let mut d = orders();
        d.connections.retain(|l| l.to != "send-email");
        d.connections.push(link("order-events", Verb::DeliversTo, "send-email"));
        let f = files(&d, "x");
        assert!(file(&f, "README.md").contains(&format!("delivers to send-email {lost}")), "{}", file(&f, "README.md"));
    }

    #[test]
    fn the_readme_says_what_nothing_takes_and_what_an_api_stops_waiting_for() {
        let whole = files(&orders(), "x");
        assert!(!file(&whole, "README.md").contains("nothing uses"));
        assert!(!file(&whole, "README.md").contains("goes nowhere") && !file(&whole, "README.md").contains("seconds at most"));
        let mut d = orders();
        d.connections.retain(|l| l.to != "send-email");
        d.components.iter_mut().find(|c| c.id == "create-order").unwrap().settings.timeout_s = Some(900);
        let f = files(&d, "x");
        let readme = file(&f, "README.md");
        assert!(readme.contains("send-email isn't connected to anything: the code creates it, and nothing uses it."), "{readme}");
        assert!(readme.contains("Nothing drawn takes what emails gets: until something does, it goes nowhere."), "{readme}");
        assert!(
            readme.contains("An API waits 30 seconds at most: past that, whoever calls create-order gets an error, whatever its timeout."),
            "{readme}"
        );
    }

    #[test]
    fn the_readme_names_the_functions_own_output_and_commands_that_run_from_its_folder() {
        let mut d = orders();
        d.components.insert(0, c("CreateOrder", Kind::DynamoTable));
        let f = files(&d, "x");
        assert!(file(&f, "terraform/outputs.tf").contains("output \"create_order_name_2\""), "the table took the first name");
        let readme = file(&f, "README.md");
        assert!(readme.contains("output -raw create_order_name_2)"), "{readme}");
        assert!(!readme.contains("cd terraform"), "the next command would look for terraform/terraform");
    }

    #[test]
    fn each_api_url_is_an_output_in_both_formats() {
        let f = files(&orders(), "x");
        let outputs = file(&f, "terraform/outputs.tf");
        assert!(outputs.contains("output \"orders_api_url\" {"), "{outputs}");
        assert!(outputs.contains("value       = awscc_apigatewayv2_api.orders_api.api_endpoint"), "{outputs}");
        let t: serde_json::Value = serde_json::from_str(file(&f, "cloudformation/orders.json")).unwrap();
        assert_eq!(t["Outputs"]["OrdersApiUrl"]["Value"], serde_json::json!({ "Fn::GetAtt": ["OrdersApi", "ApiEndpoint"] }));
    }

    #[test]
    fn a_table_key_is_the_json_string_the_awscc_provider_takes() {
        let tf = files(&orders(), "x").into_iter().find(|f| f.path == "terraform/orders.tf").unwrap().content;
        assert!(tf.contains("  key_schema = jsonencode([\n    {\n      \"AttributeName\" = \"id\""), "{tf}");
    }

    #[test]
    fn only_what_holds_data_outlives_a_deleted_stack() {
        let f = files(&orders(), "x");
        let t: serde_json::Value = serde_json::from_str(file(&f, "cloudformation/orders.json")).unwrap();
        assert_eq!(t["Resources"]["Orders"]["DeletionPolicy"], "Retain");
        assert!(t["Resources"]["CreateOrder"].get("DeletionPolicy").is_none(), "a redeploy would find its name taken");
        assert!(t["Description"].as_str().unwrap().contains("Tables and buckets are kept"));
        let mut d = orders();
        d.components.retain(|c| c.kind != Kind::DynamoTable);
        d.connections.retain(|l| l.to != "orders");
        let t: serde_json::Value = serde_json::from_str(file(&files(&d, "x"), "cloudformation/orders.json")).unwrap();
        assert!(!t["Description"].as_str().unwrap().contains("kept"), "nothing is kept: the template doesn't say so");
    }

    #[test]
    fn the_same_design_gives_the_same_files() {
        assert_eq!(files(&orders(), "2026-11-28"), files(&orders(), "2026-11-28"));
    }
}
