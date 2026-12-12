#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager, RunEvent,
};

struct DaemonState(Mutex<Option<Child>>);

fn spawn_local_taksal_server(port: u16) -> Option<Child> {
    Command::new("node")
        .args(["bin/taksal.mjs", "start", "--port", &port.to_string(), "--no-open"])
        .spawn()
        .ok()
}

fn wait_for_loopback(port: u16) {
    let addr = format!("127.0.0.1:{port}");
    for _ in 0..40 {
        if std::net::TcpStream::connect(&addr).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

fn main() {
    let port: u16 = std::env::var("TAKSAL_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4111);

    let child = spawn_local_taksal_server(port);
    wait_for_loopback(port);

    let app = tauri::Builder::default()
        .manage(DaemonState(Mutex::new(child)))
        .setup(|app| {
            let show = MenuItem::with_id(app, "show", "Show Taksal Workbench", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Taksal", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            let _tray = TrayIconBuilder::new()
                .menu(&menu)
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app_handle.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => app_handle.exit(0),
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Taksal desktop shell");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<DaemonState>() {
                if let Ok(mut guard) = state.0.lock() {
                    if let Some(mut proc_handle) = guard.take() {
                        let _ = proc_handle.kill();
                    }
                }
            }
        }
    });
}
