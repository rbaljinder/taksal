# Taksal Desktop Shell (Optional Tauri v2 Wrapper)

This directory contains an **optional**, zero-cloud-dependency thin Tauri v2 desktop wrapper around Taksal's prebuilt local workbench (`http://127.0.0.1:4111`).

## Features
- **Native Desktop Window** with zero browser chrome and crisp macOS/Linux/Windows titlebar integration.
- **System Tray Daemon Controls** (`Show / Hide Taksal`, `Open in Browser`, `Quit`).
- **Global Quick-Focus Shortcut** (`CmdOrCtrl+Shift+T`) to jump straight to Taksal from anywhere.
- **Auto-starts Local Prebuilt Server:** Resolves the Taksal root (`TAKSAL_APP_DIR`, cwd, or parent), automatically passes `--prebuilt` when `dist/server/commands.mjs` exists, waits for HTTP 200 readiness on `127.0.0.1:4111`, and tears down the child process cleanly (`kill` + `wait`) on exit.
- **Native Deep Links & Needs You Alerts:** Supports `taksal://session/:id`, `taksal://pr/:owner/:repo/:num`, `taksal://approvals`, and background OS notifications for pending approval requests.

## Prerequisites
- Rust toolchain (`rustup` + `cargo`)
- Tauri v2 CLI (`cargo install tauri-cli` or `npx @tauri-apps/cli@latest`)
- Taksal prebuilt bundle (`npm run build` in the repository root)

## Verify, Build & Run
```bash
# 1. Verify Tauri v2 manifest, capabilities, Rust entrypoint & sidecar wiring (headless CI safe)
npm run check:desktop

# 2. Build Taksal's prebuilt server bundle from repo root
npm run build

# 3. Run the native desktop shell in dev mode
cd desktop/src-tauri && cargo tauri dev

# 4. Or package a native .app / .dmg / .AppImage / .msi installer
cd desktop/src-tauri && cargo tauri build
```
