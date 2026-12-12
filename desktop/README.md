# Taksal Desktop Shell (Optional Tauri v2 Wrapper)

This directory contains an **optional**, zero-cloud-dependency thin Tauri v2 desktop wrapper around Taksal's prebuilt local workbench (`http://127.0.0.1:4111`).

## Features
- **Native Desktop Window** with zero browser chrome and crisp macOS/Linux/Windows titlebar integration.
- **System Tray Daemon Controls** (`Show / Hide Taksal`, `Open in Browser`, `Quit`).
- **Global Quick-Focus Shortcut** (`CmdOrCtrl+Shift+T`) to jump straight to Taksal from anywhere.
- **Auto-starts Local Prebuilt Server:** Spawns `node bin/taksal.mjs start --port 4111 --no-open` on launch and stops cleanly on exit.

## Prerequisites
- Rust toolchain (`rustup` + `cargo`)
- Tauri v2 CLI (`cargo install tauri-cli` or `npx @tauri-apps/cli@latest`)
- Taksal prebuilt bundle (`npm run build` in the repository root)

## Build & Run
```bash
# 1. Build Taksal's prebuilt server bundle from repo root
npm run build

# 2. Run the native desktop shell in dev mode
cd desktop/src-tauri && cargo tauri dev

# 3. Or package a native .app / .dmg / .AppImage / .msi installer
cd desktop/src-tauri && cargo tauri build
```
