//! What a drawing may say of a component beyond its name: how a function runs, what a table finds
//! its items by, and whether a table or a bucket keeps its past. What it doesn't say is decided here, and the README says so.
//!
//! Mirrored by `app/src/domain/designSettings.ts`: `tests/design-settings.json` holds what both offer
//! and decide, `tests/design-checks.json` the cases both must answer alike.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memory_mb: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeout_s: Option<u64>,
    /// Data deleted or overwritten by mistake can be brought back: a table's point-in-time
    /// recovery, a bucket's old versions.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub recovery: bool,
    /// What a table finds its items by. AWS makes the table again to change it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<KeyAttribute>,
    /// What tells apart, and orders, the items that share a key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort_key: Option<KeyAttribute>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeyAttribute {
    pub name: String,
    /// As DynamoDB says it: `S`, a string; `N`, a number; `B`, binary.
    #[serde(rename = "type", default = "string_type")]
    pub kind: String,
}

fn string_type() -> String {
    "S".into()
}

impl KeyAttribute {
    /// "`orderId`, a string".
    pub fn said(&self) -> String {
        let kind = KEY_TYPES.iter().find(|(t, _)| *t == self.kind).map_or(self.kind.as_str(), |(_, said)| said);
        format!("`{}`, {kind}", self.name)
    }

    /// AWS takes any name; these are the ones that read the same in both languages' code.
    fn is_written_plainly(&self) -> bool {
        (1..=255).contains(&self.name.len()) && self.name.chars().all(|c| c.is_ascii_alphanumeric() || "_-.:#@".contains(c))
    }
}

const KEY_TYPES: [(&str, &str); 3] = [("S", "a string"), ("N", "a number"), ("B", "binary")];
/// A table's key where the drawing doesn't say.
pub const TABLE_KEY: &str = "id";

/// The runtimes a function's code can start in, newest first of each language. Each is one AWS
/// still takes new functions on (Node.js 22 until July 2027, Python 3.12 until November 2028).
pub const RUNTIMES: [(&str, &str); 5] = [
    ("nodejs24.x", "Node.js 24"),
    ("nodejs22.x", "Node.js 22"),
    ("python3.14", "Python 3.14"),
    ("python3.13", "Python 3.13"),
    ("python3.12", "Python 3.12"),
];
pub const MEMORY_MB: u64 = 128;
pub const TIMEOUT_SECONDS: u64 = 10;

impl Settings {
    pub fn is_empty(&self) -> bool {
        *self == Settings::default()
    }

    pub fn runtime(&self) -> &str {
        self.runtime.as_deref().unwrap_or(RUNTIMES[0].0)
    }

    pub fn runtime_said(&self) -> &str {
        let id = self.runtime();
        RUNTIMES.iter().find(|(r, _)| *r == id).map_or(id, |(_, said)| said)
    }

    pub fn is_python(&self) -> bool {
        self.runtime().starts_with("python")
    }

    pub fn memory_mb(&self) -> u64 {
        self.memory_mb.unwrap_or(MEMORY_MB)
    }

    pub fn timeout_s(&self) -> u64 {
        self.timeout_s.unwrap_or(TIMEOUT_SECONDS)
    }

    pub fn key(&self) -> KeyAttribute {
        self.key.clone().unwrap_or_else(|| KeyAttribute { name: TABLE_KEY.into(), kind: string_type() })
    }

    /// Whether AWS would take a component with these. The error says what to change.
    pub fn check(&self, name: &str) -> Result<(), String> {
        let key = self.key();
        for k in std::iter::once(&key).chain(&self.sort_key) {
            if !k.is_written_plainly() {
                return Err(format!("\"{}\" can't be a key of {name}: use 1 to 255 letters, digits or any of _ - . : # @.", k.name));
            }
            if !KEY_TYPES.iter().any(|(t, _)| *t == k.kind) {
                return Err(format!("{name}'s key {} has to be S (string), N (number) or B (binary).", k.name));
            }
        }
        if self.sort_key.as_ref().is_some_and(|k| k.name == key.name) {
            return Err(format!("{name}'s key and sort key can't both be {}.", key.name));
        }
        if !RUNTIMES.iter().any(|(r, _)| *r == self.runtime()) {
            let known: Vec<&str> = RUNTIMES.iter().map(|(r, _)| *r).collect();
            return Err(format!("{name} runs {}, which no code can be written for here: use one of {}.", self.runtime(), known.join(", ")));
        }
        if !(128..=10_240).contains(&self.memory_mb()) {
            return Err(format!("{name}'s memory has to be 128 to 10240 MB."));
        }
        if !(1..=900).contains(&self.timeout_s()) {
            return Err(format!("{name}'s timeout has to be 1 to 900 seconds."));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_drawing_does_not_say_is_decided() {
        let s = Settings::default();
        assert_eq!((s.runtime_said(), s.memory_mb(), s.timeout_s()), ("Node.js 24", 128, 10));
        assert!(s.is_empty());
        assert_eq!(serde_json::to_string(&s).unwrap(), "{}");
    }

    #[test]
    fn a_function_keeps_to_what_lambda_takes() {
        let with = |s: Settings| s.check("resize");
        assert!(with(Settings { runtime: Some("java21".into()), ..Default::default() }).unwrap_err().contains("java21"));
        assert!(with(Settings { memory_mb: Some(64), ..Default::default() }).is_err());
        assert!(with(Settings { timeout_s: Some(901), ..Default::default() }).is_err());
        let python = Settings { runtime: Some("python3.13".into()), memory_mb: Some(512), timeout_s: Some(60), ..Default::default() };
        assert_eq!(python.check("resize"), Ok(()));
        assert!(python.is_python());
    }

    #[test]
    fn a_table_is_found_by_what_the_drawing_says_or_by_id() {
        let key = |name: &str, kind: &str| Some(KeyAttribute { name: name.into(), kind: kind.into() });
        assert_eq!(Settings::default().key().said(), "`id`, a string");
        let ordered = Settings { key: key("customerId", "S"), sort_key: key("placedAt", "N"), ..Default::default() };
        assert_eq!(ordered.check("orders"), Ok(()));
        assert_eq!(ordered.sort_key.as_ref().unwrap().said(), "`placedAt`, a number");

        let wrong = |s: Settings| s.check("orders").unwrap_err();
        assert!(wrong(Settings { key: key("customer id", "S"), ..Default::default() }).contains("\"customer id\""));
        assert!(wrong(Settings { key: key("id", "BOOL"), ..Default::default() }).contains("S (string)"));
        assert!(wrong(Settings { sort_key: key("id", "S"), ..Default::default() }).contains("can't both be id"));
    }

    #[test]
    fn a_key_without_a_type_is_a_string() {
        let s: Settings = serde_json::from_str(r#"{"key":{"name":"pk"}}"#).unwrap();
        assert_eq!(s.key().said(), "`pk`, a string");
    }
}
