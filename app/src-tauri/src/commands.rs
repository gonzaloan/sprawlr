//! Tauri commands: thin calls into the use cases, plus the bookkeeping the tray needs
//! (refresh state, last profile, telling every window that the snapshot changed).

use crate::state::{tray_place, Current, Desk, RefreshInfo, RefreshState};
use crate::{popover, tray, windows};
use serde::{Deserialize, Serialize};
use sprawlr_app::{
    ports::Progress, DesktopSettings, Every, RefreshOptions, ScanOptions, ScanResult, SettingsStore, SignInNeeded, SnapshotStore,
};
use sprawlr_aws::Aws;
use sprawlr_domain::status::Target;
use sprawlr_domain::Snapshot;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_notification::{NotificationExt, PermissionState};
use tauri_plugin_opener::OpenerExt;

pub fn set_state(app: &AppHandle, state: RefreshState) {
    let desk = app.state::<Desk>();
    if let Ok(mut s) = desk.refresh.lock() {
        *s = state;
    }
    redraw(app);
}

/// Shows what the desk knows now, in the popover and the tray.
fn redraw(app: &AppHandle) {
    let _ = app.emit("refresh-state", app.state::<Desk>().info());
    tray::update(app);
}

/// Progress for a person watching: the scan panel's line, and the popover's refresh line.
fn progress(app: &AppHandle, track: bool) -> Progress {
    let app = app.clone();
    std::sync::Arc::new(move |msg: String| {
        let _ = app.emit("scan-progress", msg.clone());
        if track {
            set_state(&app, RefreshState::Running { step: msg });
        }
    })
}

/// A read worked: reset the schedule, keep the new status, tell every window, redraw the
/// tray, and let the background loop reschedule from now.
pub fn succeeded(app: &AppHandle, snapshot: &Snapshot, warnings: usize) {
    let desk = app.state::<Desk>();
    if let Ok(mut s) = desk.schedule.lock() {
        s.succeeded();
    }
    if let Ok(mut c) = desk.current.lock() {
        *c = Current::of(snapshot, warnings);
    }
    set_state(app, RefreshState::Idle);
    let _ = app.emit("snapshot-changed", snapshot);
    desk.wake.notify_one();
}

/// The error lines of one component were read: the new snapshot reaches every window and the tray's
/// status. How the last health read went, and when the next one is due, stay as they were.
fn logs_read(app: &AppHandle, snapshot: &Snapshot) {
    let desk = app.state::<Desk>();
    if let Ok(mut c) = desk.current.lock() {
        *c = Current::of(snapshot, c.warnings);
    }
    redraw(app);
    let _ = app.emit("snapshot-changed", snapshot);
}

/// A read failed. A sign-in problem pauses background refresh until a read works; other
/// refresh failures slow it down. A failed scan leaves the refresh state alone (its error
/// shows in the scan panel), except for sign-in problems, which every read shares.
pub fn failed(app: &AppHandle, e: &anyhow::Error, scan: bool) -> String {
    let desk = app.state::<Desk>();
    if let Some(s) = e.downcast_ref::<SignInNeeded>() {
        if let Ok(mut sch) = desk.schedule.lock() {
            sch.failed(true);
        }
        set_state(app, RefreshState::SignInNeeded { profile: s.profile.clone(), hint: s.hint.clone() });
        return format!("{}. {}", capitalise(&s.to_string()), s.hint);
    }
    let message = capitalise(&format!("{e:#}"));
    if !scan {
        if let Ok(mut sch) = desk.schedule.lock() {
            sch.failed(false);
        }
        set_state(app, RefreshState::Failed { message: message.clone() });
        desk.wake.notify_one();
    }
    message
}

fn capitalise(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// Kept only after a read with it worked, so a failed scan with another profile never
/// points background refresh at the wrong account.
fn remember_profile(desk: &Desk, profile: &Option<String>) {
    let _ = desk.settings.update(&mut |s| s.last_profile = profile.clone());
}

const BUSY: &str = "A scan or refresh is already running. Try again when it finishes.";

#[tauri::command]
pub fn list_profiles() -> Vec<String> {
    crate::profiles::list()
}

/// Read-only scan of one account across regions, with inference, telemetry and findings.
#[tauri::command]
pub async fn scan(
    app: AppHandle,
    desk: State<'_, Desk>,
    profile: Option<String>,
    regions: Vec<String>,
    telemetry: Option<bool>,
    logs: Option<bool>,
) -> Result<ScanResult, String> {
    let _one_at_a_time = match desk.work.try_lock() {
        Ok(g) => g,
        Err(_) => {
            let _ = app.emit("scan-progress", "waiting for a health refresh to finish");
            desk.work.lock().await
        }
    };
    let opts = ScanOptions { health: telemetry.unwrap_or(true), error_logs: logs.unwrap_or(false) };
    match sprawlr_app::scan_account(&Aws::new(profile.clone(), regions), opts, Some(&desk.snapshots), &progress(&app, false)).await {
        Ok(r) => {
            remember_profile(&desk, &profile);
            succeeded(&app, &r.snapshot, r.warnings.len());
            Ok(r)
        }
        Err(e) => Err(failed(&app, &e, true)),
    }
}

/// Alarms, metrics and traces for the snapshot on screen (and error logs if it has them).
#[tauri::command]
pub async fn refresh_health(
    app: AppHandle,
    desk: State<'_, Desk>,
    profile: Option<String>,
    snapshot: Snapshot,
) -> Result<ScanResult, String> {
    let Ok(_one_at_a_time) = desk.work.try_lock() else { return Err(BUSY.into()) };
    let opts = RefreshOptions::like(&snapshot);
    match sprawlr_app::refresh_health(&Aws::new(profile.clone(), vec![]), &snapshot, opts, Some(&desk.snapshots), &progress(&app, true))
        .await
    {
        Ok(r) => {
            remember_profile(&desk, &profile);
            succeeded(&app, &r.snapshot, r.warnings.len());
            Ok(r)
        }
        Err(e) => Err(failed(&app, &e, false)),
    }
}

/// The error lines one component wrote in the last day, with the last profile used (Logs Insights,
/// billed per GB scanned: only ever when a person asks from its panel). The new snapshot reaches every
/// window as any other read does; what is answered are the parts that could not be read.
#[tauri::command]
pub async fn read_component_errors(app: AppHandle, desk: State<'_, Desk>, component: String) -> Result<Vec<String>, String> {
    let Ok(_one_at_a_time) = desk.work.try_lock() else { return Err(BUSY.into()) };
    let Some(stored) = desk.snapshots.latest().map_err(|e| e.to_string())? else {
        return Err("Scan an account first.".into());
    };
    let source = Aws::new(desk.prefs().last_profile, vec![]);
    let component = component.as_str().into();
    match sprawlr_app::read_component_errors(&source, &stored, &component, Some(&desk.snapshots), &progress(&app, false)).await {
        Ok(r) => {
            logs_read(&app, &r.snapshot);
            Ok(r.warnings)
        }
        Err(e) => Err(failed(&app, &e, true)),
    }
}

/// Opens a page of the AWS console in the person's browser. Nothing else is ever opened from here.
#[tauri::command]
pub fn open_in_aws(app: AppHandle, url: String) -> Result<(), String> {
    if !is_aws_console(&url) {
        return Err("sprawlr only opens pages of the AWS console.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

fn is_aws_console(url: &str) -> bool {
    let host = url.strip_prefix("https://").and_then(|rest| rest.split(['/', '?', '#']).next()).unwrap_or_default();
    host == "console.aws.amazon.com" || host.strip_suffix(".console.aws.amazon.com").is_some_and(is_region)
}

/// "us-east-1", "ap-southeast-2", "us-gov-west-1": letters in parts, then a number.
fn is_region(s: &str) -> bool {
    let parts: Vec<&str> = s.split('-').collect();
    let Some((number, words)) = parts.split_last() else { return false };
    let word = |w: &&str| !w.is_empty() && w.chars().all(|c| c.is_ascii_lowercase());
    words.len() >= 2 && words.iter().all(word) && !number.is_empty() && number.chars().all(|c| c.is_ascii_digit())
}

/// "Refresh health" from the tray or the popover: the stored scan, with the last profile.
#[tauri::command]
pub async fn refresh_stored(app: AppHandle) -> Result<(), String> {
    let desk = app.state::<Desk>();
    let Ok(_one_at_a_time) = desk.work.try_lock() else { return Err(BUSY.into()) };
    let Some(snapshot) = desk.snapshots.latest().map_err(|e| e.to_string())? else {
        return Err("No account read yet. Scan an account in sprawlr first.".into());
    };
    let profile = desk.prefs().last_profile;
    set_state(&app, RefreshState::Running { step: "signing in".into() });
    let opts = RefreshOptions::like(&snapshot);
    match sprawlr_app::refresh_health(&Aws::new(profile, vec![]), &snapshot, opts, Some(&desk.snapshots), &progress(&app, true)).await {
        Ok(r) => {
            succeeded(&app, &r.snapshot, r.warnings.len());
            Ok(())
        }
        Err(e) => Err(failed(&app, &e, false)),
    }
}

pub fn spawn_refresh(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let _ = refresh_stored(app).await;
    });
}

#[tauri::command]
pub fn refresh_state(desk: State<'_, Desk>) -> RefreshInfo {
    desk.info()
}

/// The last scan, if there is one, as this version reads it.
#[tauri::command]
pub fn last_snapshot(desk: State<'_, Desk>) -> Option<Snapshot> {
    desk.snapshots.latest().ok().flatten().map(|s| sprawlr_app::reread(&s))
}

#[tauri::command]
pub fn open_main(app: AppHandle, target: Option<Target>) {
    windows::open_main(&app, target);
}

#[tauri::command]
pub fn hide_popover(app: AppHandle) {
    popover::hide(&app);
}

/// Write README.md + apps/*.md into `dir`. Returns the number of pages written.
#[tauri::command]
pub fn save_docs(snapshot: Snapshot, dir: String) -> Result<usize, String> {
    sprawlr_fs::write_docs(std::path::Path::new(&dir), &sprawlr_docs::render(&snapshot)).map_err(|e| format!("{e:#}"))
}

fn today() -> String {
    chrono::Utc::now().format("%Y-%m-%d").to_string()
}

/// The code a drawn design implies, to show before it is written (spec 0008). No AWS call.
#[tauri::command]
pub fn design_code(design: sprawlr_iac::Design) -> Result<sprawlr_app::CodeExport, String> {
    sprawlr_app::design_code(&design, &today()).map_err(|e| format!("{e:#}"))
}

/// Where a design's code was written, and what it holds.
#[derive(serde::Serialize)]
pub struct Saved {
    dir: String,
    summary: sprawlr_iac::Summary,
}

/// The same code, written into a folder named after the service inside `dir`, so picking a repo
/// or ~/Documents just works. Picking the service's folder itself (one sprawlr wrote, or named
/// after it) writes there instead of nesting it; saving again writes over what sprawlr wrote.
#[tauri::command]
pub fn save_design_code(design: sprawlr_iac::Design, dir: String) -> Result<Saved, String> {
    let code = sprawlr_app::design_code(&design, &today()).map_err(|e| format!("{e:#}"))?;
    let picked = std::path::Path::new(&dir);
    let slug = sprawlr_iac::plan::slug(&design.name);
    let is_the_service = picked.join(sprawlr_fs::EXPORT_MANIFEST).exists() || picked.file_name().is_some_and(|n| n == slug.as_str());
    let target = if is_the_service { picked.to_path_buf() } else { picked.join(&slug) };
    sprawlr_fs::write_export(&target, &code.files, &[]).map_err(|e| format!("{e:#}"))?;
    Ok(Saved { dir: target.display().to_string(), summary: code.summary })
}

/// Terraform, CloudFormation and the documentation for the account or one app, written into
/// `dir` from each resource's configuration as it is now (ADR 0006). The demo account is read
/// from its fixture; any other snapshot from AWS with `profile`.
#[tauri::command]
pub async fn export_code(
    app: AppHandle,
    snapshot: Snapshot,
    app_name: Option<String>,
    profile: Option<String>,
    demo: bool,
    dir: String,
) -> Result<sprawlr_iac::Summary, String> {
    let scope = app_name.map(sprawlr_iac::Scope::App).unwrap_or(sprawlr_iac::Scope::Account);
    let date = today();
    let emitter = app.clone();
    let progress: Progress = std::sync::Arc::new(move |m: String| {
        let _ = emitter.emit("export-progress", m);
    });
    let result = if demo {
        sprawlr_app::export_code(&sprawlr_app::demo::Demo, &snapshot, &scope, &date, &progress).await
    } else {
        sprawlr_app::export_code(&Aws::for_snapshot(profile, &snapshot), &snapshot, &scope, &date, &progress).await
    };
    let export = result.map_err(|e| failed(&app, &e, true))?;
    sprawlr_fs::write_export(std::path::Path::new(&dir), &export.files, &sprawlr_docs::render(&snapshot)).map_err(|e| format!("{e:#}"))?;
    Ok(export.summary)
}

/// Settings as the popover shows them.
#[derive(Debug, Serialize)]
pub struct SettingsView {
    pub background: Option<Every>,
    pub notifications: bool,
    pub launch_at_login: bool,
    pub close_to_tray: bool,
    /// The profile of the last scan or refresh (`None`: default credentials).
    pub profile: Option<String>,
    /// "menu bar" or "system tray".
    pub place: &'static str,
    /// Something the person should know about the last change (a permission the OS refused).
    pub notice: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SettingsInput {
    pub background: Option<Every>,
    pub notifications: bool,
    pub launch_at_login: bool,
    pub close_to_tray: bool,
}

fn view(app: &AppHandle, prefs: &DesktopSettings, notice: Option<String>) -> SettingsView {
    let desk = app.state::<Desk>();
    SettingsView {
        background: prefs.background,
        notifications: prefs.notifications,
        // The OS is the source of truth: a login item removed in system settings shows as off.
        launch_at_login: app.autolaunch().is_enabled().unwrap_or(false),
        close_to_tray: desk.close_to_tray(),
        profile: prefs.last_profile.clone(),
        place: tray_place(),
        notice,
    }
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> SettingsView {
    let prefs = app.state::<Desk>().prefs();
    view(&app, &prefs, None)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, input: SettingsInput) -> Result<SettingsView, String> {
    let desk = app.state::<Desk>();
    let prefs = desk.prefs();
    let mut notice = None;

    let mut notifications = input.notifications;
    if notifications && !prefs.notifications {
        let n = app.notification();
        let granted = match n.permission_state() {
            Ok(PermissionState::Granted) => true,
            _ => matches!(n.request_permission(), Ok(PermissionState::Granted)),
        };
        if !granted {
            notifications = false;
            notice = Some("Notifications are turned off for sprawlr in your system settings.".into());
        }
    }

    let autostart = app.autolaunch();
    if input.launch_at_login != autostart.is_enabled().unwrap_or(false) {
        let changed = if input.launch_at_login { autostart.enable() } else { autostart.disable() };
        if let Err(e) = changed {
            notice = Some(format!("Could not change login items: {e}"));
        }
    }

    let prefs = desk
        .settings
        .update(&mut |s| {
            s.background = input.background;
            s.notifications = notifications;
            s.close_to_tray = Some(input.close_to_tray);
        })
        .map_err(|e| e.to_string())?;
    desk.wake.notify_one();
    Ok(view(&app, &prefs, notice))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design() -> sprawlr_iac::Design {
        serde_json::from_str(include_str!("../../../examples/demo-design/design.json")).unwrap()
    }

    #[test]
    fn the_code_of_a_design_is_shown_before_it_is_written() {
        let code = design_code(design()).unwrap();
        assert!(code.files.iter().any(|f| f.path == "terraform/orders.tf"));
        assert_eq!(code.summary.title, "orders");
    }

    #[test]
    fn a_design_is_saved_in_a_folder_named_after_it_inside_the_one_picked() {
        let picked = std::env::temp_dir().join(format!("sprawlr-design-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&picked);
        std::fs::create_dir_all(&picked).unwrap();
        // A folder with other files in it, like a repo or ~/Documents.
        std::fs::write(picked.join("notes.txt"), "mine").unwrap();
        let path = picked.to_string_lossy().to_string();
        let saved = save_design_code(design(), path.clone()).unwrap();
        assert_eq!(saved.summary.resources, 23);
        assert_eq!(std::path::PathBuf::from(&saved.dir), picked.join("orders"));
        for file in ["README.md", "design.json", "terraform/outputs.tf", "cloudformation/orders.json"] {
            assert!(picked.join("orders").join(file).exists(), "{file} was not written");
        }
        save_design_code(design(), path).expect("saving again writes over what sprawlr wrote");
        assert_eq!(std::fs::read_to_string(picked.join("notes.txt")).unwrap(), "mine");
        // Picking the service's own folder writes there, not in orders/orders.
        let again = save_design_code(design(), picked.join("orders").to_string_lossy().to_string()).unwrap();
        assert_eq!(std::path::PathBuf::from(&again.dir), picked.join("orders"));
        assert!(!picked.join("orders").join("orders").exists());
        let _ = std::fs::remove_dir_all(&picked);
    }

    #[test]
    fn a_folder_named_after_the_service_with_files_of_its_own_is_left_alone() {
        let picked = std::env::temp_dir().join(format!("sprawlr-design-foreign-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&picked);
        std::fs::create_dir_all(picked.join("orders")).unwrap();
        std::fs::write(picked.join("orders").join("main.tf"), "mine").unwrap();
        let err = save_design_code(design(), picked.to_string_lossy().to_string()).err().unwrap();
        assert!(err.contains("already has files sprawlr did not write"), "{err}");
        assert_eq!(std::fs::read_to_string(picked.join("orders").join("main.tf")).unwrap(), "mine");
        let _ = std::fs::remove_dir_all(&picked);
    }

    #[test]
    fn a_design_aws_would_refuse_is_not_written() {
        let mut d = design();
        d.region = "mars".into();
        assert!(design_code(d).unwrap_err().contains("mars is not an AWS region"));
    }

    #[test]
    fn only_the_aws_console_is_opened() {
        for ok in [
            "https://console.aws.amazon.com/iam/home",
            "https://us-east-1.console.aws.amazon.com/lambda/home?region=us-east-1#/functions/a",
        ] {
            assert!(is_aws_console(ok), "{ok}");
        }
        for no in [
            "http://console.aws.amazon.com/",
            "https://console.aws.amazon.com.example.com/",
            "https://example.com/#.console.aws.amazon.com",
            "https://user@us-east-1.console.aws.amazon.com/",
            "file:///etc/passwd",
            "https://.console.aws.amazon.com/",
            "https://phd.console.aws.amazon.com/",
            "https://us-east-1.console.aws.amazon.com:8443/",
        ] {
            assert!(!is_aws_console(no), "{no}");
        }
    }
}
