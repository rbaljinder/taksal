#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;

struct DaemonState {
    child: Mutex<Option<Child>>,
    port: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    is_desktop: bool,
    port: u16,
    summon_shortcut: &'static str,
    deep_link_scheme: &'static str,
}

fn is_port_listening(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{port}").parse().unwrap(),
        Duration::from_millis(120),
    )
    .is_ok()
}

fn is_http_ready(port: u16) -> bool {
    let addr = format!("127.0.0.1:{port}");
    let Ok(parsed) = addr.parse() else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&parsed, Duration::from_millis(200)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(350)));
    let req = format!("GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 64];
    match stream.read(&mut buf) {
        Ok(n) if n > 0 => {
            let head = String::from_utf8_lossy(&buf[..n]);
            head.starts_with("HTTP/1.") && (head.contains(" 200") || head.contains(" 30"))
        }
        _ => false,
    }
}

fn resolve_taksal_app_dir() -> Option<std::path::PathBuf> {
    if let Ok(explicit) = std::env::var("TAKSAL_APP_DIR") {
        let p = std::path::PathBuf::from(explicit);
        if p.join("bin").join("taksal.mjs").exists() {
            return Some(p);
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        for candidate in [
            cwd.clone(),
            cwd.join(".."),
            cwd.join("..").join(".."),
        ] {
            if candidate.join("bin").join("taksal.mjs").exists() {
                return Some(candidate);
            }
        }
    }
    None
}

fn build_sidecar_args(port: u16, has_prebuilt: bool) -> Vec<String> {
    let mut args = vec!["bin/taksal.mjs".to_string(), "start".to_string()];
    if has_prebuilt {
        args.push("--prebuilt".to_string());
    }
    args.push("--port".to_string());
    args.push(port.to_string());
    args.push("--host".to_string());
    args.push("127.0.0.1".to_string());
    args.push("--no-open".to_string());
    args
}

fn spawn_local_taksal_server(port: u16) -> Option<Child> {
    if is_port_listening(port) {
        return None;
    }
    let app_dir = resolve_taksal_app_dir();
    let has_prebuilt = app_dir
        .as_ref()
        .map(|d| d.join("dist").join("server").join("commands.mjs").exists())
        .unwrap_or(false);
    let args = build_sidecar_args(port, has_prebuilt);
    let mut cmd = Command::new("node");
    cmd.args(args);
    if let Some(dir) = app_dir {
        cmd.current_dir(dir);
    }
    cmd.spawn().ok()
}

fn wait_for_loopback(port: u16) {
    for _ in 0..90 {
        if is_http_ready(port) {
            return;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// Convert a `taksal://` deep link into a local workbench URL on `127.0.0.1:{port}`.
fn parse_taksal_deep_link(raw_url: &str, port: u16) -> Option<String> {
    let trimmed = raw_url.trim();
    let rest = trimmed
        .strip_prefix("taksal://")
        .or_else(|| trimmed.strip_prefix("TAKSAL://"))?;
    let clean = rest.trim_matches('/');
    if clean.is_empty() {
        return Some(format!("http://127.0.0.1:{port}/"));
    }
    let parts: Vec<&str> = clean.split('/').filter(|s| !s.is_empty()).collect();
    match parts.as_slice() {
        ["session", id] if id.chars().all(|c| c.is_ascii_digit()) => {
            Some(format!("http://127.0.0.1:{port}/?session={id}"))
        }
        ["workspace", id] if id.chars().all(|c| c.is_ascii_digit()) => {
            Some(format!("http://127.0.0.1:{port}/?workspace={id}"))
        }
        ["pr", owner, repo, num] if num.chars().all(|c| c.is_ascii_digit()) => Some(format!(
            "http://127.0.0.1:{port}/?view=github&pr={owner}/{repo}%23{num}"
        )),
        ["view", tab] => {
            let safe: String = tab
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if safe.is_empty() {
                None
            } else {
                Some(format!("http://127.0.0.1:{port}/?view={safe}"))
            }
        }
        ["file", rest_parts @ ..] if !rest_parts.is_empty() => {
            let joined = rest_parts.join("/");
            if joined.contains("..") || joined.contains('\0') {
                return None;
            }
            let encoded = joined.replace(' ', "%20");
            Some(format!("http://127.0.0.1:{port}/?file={encoded}"))
        }
        ["approvals"] => Some(format!("http://127.0.0.1:{port}/?view=cluster&focus=approvals")),
        _ => Some(format!("http://127.0.0.1:{port}/")),
    }
}

/// Format live system tray tooltip summarizing pending `Needs You` approvals & autonomy state.
fn format_tray_status_tooltip(pending_approvals: usize, active_runs: usize, paused: bool) -> String {
    let state = if paused { "Autonomy Paused" } else { "Autonomy Active" };
    if pending_approvals > 0 {
        format!("Taksal · {pending_approvals} Needs You · {active_runs} active · {state}")
    } else if active_runs > 0 {
        format!("Taksal · {active_runs} active · {state}")
    } else {
        format!("Taksal — Multi-Agent Coding Workbench ({state})")
    }
}

/// Build clean, bounded native OS notification title & body for a `Needs You` approval event.
fn build_approval_notification_payload(tool: &str, preview: &str) -> (String, String) {
    let clean_tool = tool.trim();
    let label = if clean_tool.is_empty() { "tool" } else { clean_tool };
    let title = format!("Taksal · Needs You ({label})");
    let collapsed: String = preview.split_whitespace().collect::<Vec<_>>().join(" ");
    let body = if collapsed.is_empty() {
        "An agent action requires your approval.".to_string()
    } else if collapsed.chars().count() > 140 {
        let clipped: String = collapsed.chars().take(137).collect();
        format!("{clipped}...")
    } else {
        collapsed
    };
    (title, body)
}

fn focus_and_navigate(app_handle: &AppHandle, target_url: Option<&str>) {
    if let Some(win) = app_handle.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        if let Some(url) = target_url {
            if let Ok(parsed) = url.parse() {
                let _ = win.navigate(parsed);
            }
        }
    }
}

fn toggle_main_window(app_handle: &AppHandle) {
    if let Some(win) = app_handle.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
    }
}

fn fetch_loopback_json(port: u16, method: &str, path: &str, body: Option<&str>) -> Option<serde_json::Value> {
    let addr = format!("127.0.0.1:{port}");
    let mut stream = TcpStream::connect_timeout(&addr.parse().ok()?, Duration::from_millis(400)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
    let payload = body.unwrap_or("");
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
        payload.len()
    );
    stream.write_all(req.as_bytes()).ok()?;
    let mut raw = String::new();
    let _ = stream.read_to_string(&mut raw);
    let body_start = raw.find("\r\n\r\n")?;
    serde_json::from_str(&raw[body_start + 4..]).ok()
}

fn spawn_approval_notification_poller(app_handle: AppHandle, port: u16) {
    std::thread::spawn(move || {
        let mut seen_ids: HashSet<i64> = HashSet::new();
        let mut initialized = false;
        loop {
            std::thread::sleep(Duration::from_secs(15));
            if let Some(json) = fetch_loopback_json(port, "GET", "/api/apps/taksal/v1/approval?status=pending", None) {
                let items = json
                    .get("items")
                    .or_else(|| json.get("data"))
                    .and_then(|v| v.as_array());
                if let Some(list) = items {
                    if let Some(tray) = app_handle.tray_by_id("taksal-tray") {
                        let tooltip = format_tray_status_tooltip(list.len(), 0, false);
                        let _ = tray.set_tooltip(Some(tooltip));
                    }
                    for item in list {
                        let id = item.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
                        if id <= 0 {
                            continue;
                        }
                        if !initialized {
                            seen_ids.insert(id);
                            continue;
                        }
                        if seen_ids.insert(id) {
                            let tool = item.get("tool_name").and_then(|v| v.as_str()).unwrap_or("tool");
                            let preview = item
                                .get("command_preview")
                                .and_then(|v| v.as_str())
                                .unwrap_or("An agent action requires your approval.");
                            let (title, body) = build_approval_notification_payload(tool, preview);
                            let _ = app_handle
                                .notification()
                                .builder()
                                .title(title)
                                .body(body)
                                .show();
                        }
                    }
                    initialized = true;
                }
            }
        }
    });
}

#[tauri::command]
fn get_desktop_info(state: tauri::State<'_, DaemonState>) -> DesktopInfo {
    DesktopInfo {
        is_desktop: true,
        port: state.port,
        summon_shortcut: "CmdOrCtrl+Shift+T",
        deep_link_scheme: "taksal://",
    }
}

#[tauri::command]
async fn pick_local_folder(app: AppHandle) -> Option<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder.map(|p| p.to_string()));
    });
    rx.recv().ok().flatten()
}

#[tauri::command]
fn notify_needs_you(app: AppHandle, title: String, body: String) -> bool {
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .is_ok()
}

fn main() {
    let port: u16 = std::env::var("TAKSAL_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4111);

    let child = spawn_local_taksal_server(port);
    wait_for_loopback(port);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app_handle, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_main_window(app_handle);
                    }
                })
                .build(),
        )
        .manage(DaemonState {
            child: Mutex::new(child),
            port,
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_info,
            pick_local_folder,
            notify_needs_you
        ])
        .setup(move |app| {
            let show = MenuItem::with_id(app, "show", "Show Taksal Workbench", true, None::<&str>)?;
            let approvals = MenuItem::with_id(app, "approvals", "Needs You Approvals", true, None::<&str>)?;
            let toggle_autonomy =
                MenuItem::with_id(app, "toggle_autonomy", "Pause / Resume Autonomy", true, None::<&str>)?;
            let open_browser = MenuItem::with_id(app, "open_browser", "Open in Browser", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Taksal", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[&show, &approvals, &toggle_autonomy, &open_browser, &sep, &quit],
            )?;

            let _tray = TrayIconBuilder::with_id("taksal-tray")
                .tooltip(format_tray_status_tooltip(0, 0, false))
                .menu(&menu)
                .on_menu_event(move |app_handle, event| match event.id.as_ref() {
                    "show" => focus_and_navigate(app_handle, None),
                    "approvals" => {
                        let url = format!("http://127.0.0.1:{port}/?view=cluster&focus=approvals");
                        focus_and_navigate(app_handle, Some(&url));
                    }
                    "toggle_autonomy" => {
                        let _ = fetch_loopback_json(
                            port,
                            "POST",
                            "/api/apps/taksal/v1/commands/manageAutonomyPolicy",
                            Some("{\"action\":\"toggle_pause\"}"),
                        );
                    }
                    "open_browser" => {
                        let url = format!("http://127.0.0.1:{port}/");
                        #[allow(deprecated)]
                        let _ = tauri_plugin_shell::ShellExt::shell(app_handle).open(url, None);
                    }
                    "quit" => app_handle.exit(0),
                    _ => {}
                })
                .build(app)?;

            // Global summon shortcut (CmdOrCtrl+Shift+T)
            let _ = app.global_shortcut().register("CmdOrCtrl+Shift+T");

            // Handle `taksal://` deep links cleanly
            let handle_for_links = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if let Some(target) = parse_taksal_deep_link(url.as_str(), port) {
                        focus_and_navigate(&handle_for_links, Some(&target));
                    }
                }
            });

            // Start native Needs You approval OS notification poller
            spawn_approval_notification_poller(app.handle().clone(), port);

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Taksal desktop shell");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            if let Some(state) = app_handle.try_state::<DaemonState>() {
                if let Ok(mut guard) = state.child.lock() {
                    if let Some(mut proc_handle) = guard.take() {
                        let _ = proc_handle.kill();
                        let _ = proc_handle.wait();
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{
        build_approval_notification_payload, build_sidecar_args, format_tray_status_tooltip,
        parse_taksal_deep_link,
    };

    #[test]
    fn builds_sidecar_args_with_and_without_prebuilt() {
        assert_eq!(
            build_sidecar_args(4111, true),
            vec![
                "bin/taksal.mjs",
                "start",
                "--prebuilt",
                "--port",
                "4111",
                "--host",
                "127.0.0.1",
                "--no-open"
            ]
        );
        assert_eq!(
            build_sidecar_args(4222, false),
            vec![
                "bin/taksal.mjs",
                "start",
                "--port",
                "4222",
                "--host",
                "127.0.0.1",
                "--no-open"
            ]
        );
    }

    #[test]
    fn routes_taksal_deep_links() {
        assert_eq!(
            parse_taksal_deep_link("taksal://session/42", 4111).as_deref(),
            Some("http://127.0.0.1:4111/?session=42")
        );
        assert_eq!(
            parse_taksal_deep_link("taksal://workspace/9", 4111).as_deref(),
            Some("http://127.0.0.1:4111/?workspace=9")
        );
        assert_eq!(
            parse_taksal_deep_link("taksal://pr/rbaljinder/taksal/12", 4111).as_deref(),
            Some("http://127.0.0.1:4111/?view=github&pr=rbaljinder/taksal%2312")
        );
        assert_eq!(
            parse_taksal_deep_link("taksal://view/routines", 4111).as_deref(),
            Some("http://127.0.0.1:4111/?view=routines")
        );
        assert_eq!(
            parse_taksal_deep_link("taksal://file/server/agent.ts", 4111).as_deref(),
            Some("http://127.0.0.1:4111/?file=server/agent.ts")
        );
        assert_eq!(parse_taksal_deep_link("taksal://file/../etc/passwd", 4111), None);
        assert_eq!(
            parse_taksal_deep_link("taksal://approvals", 4111).as_deref(),
            Some("http://127.0.0.1:4111/?view=cluster&focus=approvals")
        );
    }

    #[test]
    fn formats_tray_tooltip_and_approval_notification() {
        assert_eq!(
            format_tray_status_tooltip(2, 1, false),
            "Taksal · 2 Needs You · 1 active · Autonomy Active"
        );
        assert_eq!(
            format_tray_status_tooltip(0, 0, true),
            "Taksal — Multi-Agent Coding Workbench (Autonomy Paused)"
        );
        let (title, body) = build_approval_notification_payload("run_command", "  npm   run\nbuild  ");
        assert_eq!(title, "Taksal · Needs You (run_command)");
        assert_eq!(body, "npm run build");
    }
}
