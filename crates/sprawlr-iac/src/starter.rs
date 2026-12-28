//! The code a designed function starts with. It does nothing yet and never pretends to: an API's
//! caller is told so, and work from anywhere else fails, so nothing counts it as done and a queue keeps it.

use crate::model::{CodeFile, STARTERS};
use crate::settings::Settings;
use std::fmt::Write;

/// A function to write the first code of.
pub struct Starter<'a> {
    pub name: &'a str,
    pub settings: &'a Settings,
    /// What it finds in its environment: a variable, and what it refers to.
    pub variables: Vec<(&'a str, &'a str)>,
    /// Only an API calls it, so what it returns is the answer someone gets.
    pub answers_an_api: bool,
}

/// Where a function's code starts: `functions/create-order/index.mjs`.
pub fn path(name: &str, settings: &Settings) -> String {
    format!("{STARTERS}{name}/index.{}", if settings.is_python() { "py" } else { "mjs" })
}

pub fn file(f: &Starter) -> CodeFile {
    let python = f.settings.is_python();
    let (comment, environment) = if python { ("#", "os.environ") } else { ("//", "process.env") };
    let runs = if python { f.settings.runtime_said().to_string() } else { format!("{}, an ES module", f.settings.runtime_said()) };
    let dependencies = if python {
        "For dependencies, run `pip install --target . <package>` in this folder"
    } else {
        "For dependencies, add a package.json to this folder and run `npm install`"
    };
    let mut s = format!(
        "{comment} {}: the code AWS runs for each event ({runs}). Write yours here.\n{comment} {dependencies}: the whole folder is deployed.\n",
        f.name
    );
    if !f.variables.is_empty() {
        let _ = writeln!(s, "{comment}\n{comment} What it talks to, in {environment}:");
        for (key, says) in &f.variables {
            let _ = writeln!(s, "{comment}   {key}: {says}");
        }
    }
    let said = format!("{} isn't written yet", f.name);
    s.push_str(&match (python, f.answers_an_api) {
        (false, true) => format!(
            "\nexport const handler = async (event) => {{\n  return {{ statusCode: 501, body: JSON.stringify({{ message: \"{said}\" }}) }};\n}};\n"
        ),
        (false, false) => format!("\nexport const handler = async (event) => {{\n  throw new Error(\"{said}\");\n}};\n"),
        (true, true) => format!(
            "\nimport json\n\n\ndef handler(event, context):\n    return {{\"statusCode\": 501, \"body\": json.dumps({{\"message\": \"{said}\"}})}}\n"
        ),
        (true, false) => format!("\n\ndef handler(event, context):\n    raise NotImplementedError(\"{said}\")\n"),
    });
    CodeFile { path: path(f.name, f.settings), content: s }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn starter(runtime: Option<&str>, answers_an_api: bool) -> CodeFile {
        let settings = Settings { runtime: runtime.map(String::from), ..Default::default() };
        file(&Starter { name: "create-order", settings: &settings, variables: vec![("ORDERS_TABLE", "orders")], answers_an_api })
    }

    #[test]
    fn it_never_says_it_did_what_it_did_not() {
        let api = starter(None, true);
        assert!(api.content.contains("statusCode: 501") && api.content.contains("isn't written yet"), "{}", api.content);
        let worker = starter(None, false);
        assert!(worker.content.contains("throw new Error"), "a message it doesn't handle has to come back: {}", worker.content);
        assert!(!worker.content.contains("statusCode"));
    }

    #[test]
    fn it_never_logs_the_event_which_may_hold_personal_data() {
        assert!(!starter(None, true).content.contains("console.log"));
    }

    #[test]
    fn it_is_in_the_language_the_function_runs() {
        assert_eq!(starter(None, true).path, "functions/create-order/index.mjs");
        let python = starter(Some("python3.13"), true);
        assert_eq!(python.path, "functions/create-order/index.py");
        assert!(python.content.starts_with("# create-order: the code AWS runs for each event (Python 3.13)."), "{}", python.content);
        assert!(python.content.contains("def handler(event, context):"));
        assert!(python.content.contains("os.environ") && python.content.contains("ORDERS_TABLE: orders"));
        assert!(starter(Some("python3.13"), false).content.contains("raise NotImplementedError"));
    }
}
