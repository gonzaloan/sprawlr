//! The design generator compiled for the browser (spec 0008): the web demo hands it a drawing
//! as JSON and gets back the same files the desktop app and `sprawlr design` write.
//!
//! No wasm-bindgen: three plain exports and the page's own memory, so the module needs no glue.

use serde::Deserialize;
use sprawlr_iac::{design, CodeFile, Design, Summary};

#[derive(Deserialize)]
struct Request {
    design: Design,
    /// The day for the files' headers: the generator reads no clock.
    date: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Response {
    Ok { files: Vec<CodeFile>, summary: Summary },
    Error(String),
}

/// `{"design": …, "date": "2026-12-15"}` in, `{"ok": {files, summary}}` or `{"error": "…"}` out.
pub fn respond(request: &str) -> String {
    let answer = match serde_json::from_str::<Request>(request) {
        Err(e) => Response::Error(format!("This isn't a design: {e}")),
        Ok(r) => match design::write(&r.design, &r.date) {
            Ok((files, summary)) => Response::Ok { files, summary },
            Err(problem) => Response::Error(problem),
        },
    };
    serde_json::to_string(&answer).unwrap_or_else(|e| serde_json::json!({ "error": e.to_string() }).to_string())
}

/// Room for `len` bytes, for the page to write a request into.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    match layout(len) {
        // SAFETY: the layout has a size above zero.
        Some(l) => unsafe { std::alloc::alloc(l) },
        None => std::ptr::NonNull::dangling().as_ptr(),
    }
}

/// Gives back what `alloc` or `design_code` handed out.
///
/// # Safety
/// `ptr` and `len` must be a pair this module handed out, freed once.
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    if let Some(l) = layout(len) {
        std::alloc::dealloc(ptr, l);
    }
}

/// How `len` bytes are laid out; none for zero bytes, which take no memory.
fn layout(len: usize) -> Option<std::alloc::Layout> {
    (len > 0).then(|| std::alloc::Layout::array::<u8>(len).expect("a request fits in memory"))
}

/// Reads the request at `ptr` (`len` bytes of UTF-8) and returns where the answer is: four bytes
/// of its length (little-endian), then the JSON. The page frees it with `dealloc(ptr, 4 + length)`.
///
/// # Safety
/// `ptr` must point to `len` bytes the page wrote after `alloc(len)`.
#[no_mangle]
pub unsafe extern "C" fn design_code(ptr: *const u8, len: usize) -> *mut u8 {
    let request = String::from_utf8_lossy(std::slice::from_raw_parts(ptr, len));
    let answer = respond(&request).into_bytes();
    let out = alloc(4 + answer.len());
    std::ptr::copy_nonoverlapping((answer.len() as u32).to_le_bytes().as_ptr(), out, 4);
    std::ptr::copy_nonoverlapping(answer.as_ptr(), out.add(4), answer.len());
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const EXAMPLE: &str = include_str!("../../../examples/demo-design/design.json");

    fn ask(design: &str) -> Value {
        serde_json::from_str(&respond(&format!(r#"{{"design": {design}, "date": "2026-12-15"}}"#))).unwrap()
    }

    #[test]
    fn a_drawing_gets_the_same_files_as_the_cli() {
        let answer = ask(EXAMPLE);
        let paths: Vec<&str> = answer["ok"]["files"].as_array().unwrap().iter().map(|f| f["path"].as_str().unwrap()).collect();
        assert!(paths.contains(&"README.md") && paths.contains(&"design.json"), "{paths:?}");
        assert!(paths.iter().any(|p| p.starts_with("terraform/")) && paths.iter().any(|p| p.starts_with("cloudformation/")), "{paths:?}");
        assert!(answer["ok"]["summary"]["resources"].as_u64().unwrap() > 0);
    }

    #[test]
    fn a_drawing_the_code_cant_be_written_for_says_why() {
        let d: Value = serde_json::from_str(EXAMPLE).unwrap();
        let mut broken = d.clone();
        broken["connections"] = serde_json::json!([{"from": "nope", "to": "nope", "verb": "invokes"}]);
        assert!(ask(&broken.to_string())["error"].as_str().is_some_and(|e| !e.is_empty()));
    }

    #[test]
    fn what_isnt_a_design_is_an_error_not_a_crash() {
        let answer: Value = serde_json::from_str(&respond("{")).unwrap();
        assert!(answer["error"].as_str().unwrap().starts_with("This isn't a design"));
    }

    #[test]
    fn the_answer_is_framed_with_its_length() {
        let request = format!(r#"{{"design": {EXAMPLE}, "date": "2026-12-15"}}"#);
        unsafe {
            let p = design_code(request.as_ptr(), request.len());
            let len = u32::from_le_bytes(std::slice::from_raw_parts(p, 4).try_into().unwrap()) as usize;
            let body = std::str::from_utf8(std::slice::from_raw_parts(p.add(4), len)).unwrap();
            assert!(body.starts_with(r#"{"ok":"#));
            dealloc(p, 4 + len);
        }
    }
}
