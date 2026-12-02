/*!
 * lib.rs — KIRO-BIOS Tauri v2 command surface
 *
 * Security rules (enforced by architecture.md / steering/tech.md):
 *   • `launch_desktop_app` matches app_id against a HARDCODED allowlist only.
 *     Raw user strings are NEVER passed to a shell executor.
 *   • All Tauri commands return `Result<T, String>` for clean frontend handling.
 *   • Filesystem writes are confined to the OS app-data `memory_cards/` directory.
 *   • sysinfo is used read-only; it never spawns child processes.
 */

use std::path::PathBuf;

use serde::Serialize;
use sysinfo::System;
use tauri::{command, AppHandle, Manager};

// ─────────────────────────────────────────────────────────────────────────────
// 1. System Telemetry
// ─────────────────────────────────────────────────────────────────────────────

/// Snapshot returned to the frontend by `get_system_telemetry`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetrySnapshot {
    cpu_usage:       f32,
    memory_used_pct: f32,
    os_name:         String,
}

/// Returns lightweight CPU %, RAM %, and OS name.
/// Uses `sysinfo` with a single refresh cycle — never spawns child processes.
#[command]
pub fn get_system_telemetry() -> Result<TelemetrySnapshot, String> {
    let mut sys = System::new_all();
    sys.refresh_all();

    // CPU — average across all logical cores
    let cpu_usage = sys.global_cpu_usage();

    // Memory
    let total = sys.total_memory();
    let used  = sys.used_memory();
    let memory_used_pct = if total > 0 {
        (used as f64 / total as f64 * 100.0) as f32
    } else {
        0.0
    };

    let os_name = System::long_os_version().unwrap_or_else(|| "Unknown OS".into());

    Ok(TelemetrySnapshot { cpu_usage, memory_used_pct, os_name })
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Desktop App Launcher (allowlist-only)
// ─────────────────────────────────────────────────────────────────────────────

/// Strictly-allowlisted app IDs → OS-level executable names / paths.
/// Only these four IDs are accepted; any other value returns an Err.
fn allowlisted_command(app_id: &str) -> Option<&'static str> {
    match app_id {
        "vscode"   => Some("code"),
        "terminal" => {
            // Platform-specific: use common terminal emulators
            #[cfg(target_os = "windows")] { Some("wt") }   // Windows Terminal
            #[cfg(target_os = "macos")]   { Some("open -a Terminal") }
            #[cfg(target_os = "linux")]   { Some("xterm") }
        }
        "steam"    => Some("steam"),
        "browser"  => {
            // Let the OS open the default browser by launching an empty URL
            // via `open`/`xdg-open`/`start`. We use a benign placeholder.
            #[cfg(target_os = "windows")] { Some("explorer") }
            #[cfg(target_os = "macos")]   { Some("open") }
            #[cfg(target_os = "linux")]   { Some("xdg-open") }
        }
        _ => None,
    }
}

/// Launch a desktop application by its allowlisted ID.
/// Returns `Err` for any unrecognised `app_id` — raw strings are never executed.
#[command]
pub fn launch_desktop_app(app_id: String) -> Result<String, String> {
    let exe = allowlisted_command(&app_id)
        .ok_or_else(|| format!("Unknown app_id '{}' — not in allowlist", app_id))?;

    // `std::process::Command::new` with no shell interpolation
    std::process::Command::new(exe)
        .spawn()
        .map(|_| format!("Launched '{}'", app_id))
        .map_err(|e| format!("Failed to launch '{}': {}", app_id, e))
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Memory Card File I/O
// ─────────────────────────────────────────────────────────────────────────────

/// Resolve the `memory_cards/` directory inside the OS app-data folder.
/// Creates the directory if it does not exist.
fn memory_cards_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app data dir: {}", e))?;
    let dir = base.join("memory_cards");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Cannot create memory_cards dir: {}", e))?;
    Ok(dir)
}

/// Sanitise a filename: strip directory separators and limit extension to `.kiromc`.
fn safe_filename(raw: &str) -> String {
    // Strip any path separators
    let stem: String = raw
        .chars()
        .filter(|&c| c != '/' && c != '\\' && c != ':')
        .collect();
    // Ensure it ends with .kiromc
    if stem.ends_with(".kiromc") {
        stem
    } else {
        format!("{}.kiromc", stem)
    }
}

/// Write a `.kiromc` JSON payload to the OS app-data `memory_cards/` directory.
#[command]
pub fn write_memory_card(
    app:          AppHandle,
    filename:     String,
    json_payload: String,
) -> Result<String, String> {
    let dir  = memory_cards_dir(&app)?;
    let name = safe_filename(&filename);
    let path = dir.join(&name);

    std::fs::write(&path, json_payload.as_bytes())
        .map_err(|e| format!("Failed to write {}: {}", name, e))?;

    Ok(format!("Saved {}", name))
}

/// List the filenames of all saved `.kiromc` snapshots.
#[command]
pub fn list_memory_cards(app: AppHandle) -> Result<Vec<String>, String> {
    let dir = memory_cards_dir(&app)?;

    let entries = std::fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read memory_cards dir: {}", e))?;

    let mut names: Vec<String> = entries
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let name  = entry.file_name().into_string().ok()?;
            if name.ends_with(".kiromc") { Some(name) } else { None }
        })
        .collect();

    names.sort(); // deterministic ordering
    Ok(names)
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Tauri App Builder
// ─────────────────────────────────────────────────────────────────────────────

/// Entry point called from `main.rs`.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            get_system_telemetry,
            launch_desktop_app,
            write_memory_card,
            list_memory_cards,
        ])
        .run(tauri::generate_context!())
        .expect("error while running KIRO-BIOS");
}
