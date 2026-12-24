# Building & Testing Project Cortex on Windows 11 (Option A: Tauri 2 + Bundled Node.js Sidecar)

Project Cortex v`0.5.0` uses **Option A**: a Tauri 2 Windows desktop executable that spawns a **bundled Windows x64 Node.js runtime** running the packaged **Next.js standalone backend** exclusively on `127.0.0.1` (ephemeral free port). Users do **not** need to install Node.js separately.

## Automated Build via GitHub Actions (Recommended)

The workflow at `.github/workflows/build-windows.yml` uses the repository's actual lockfile (`bun.lock`) on `windows-latest`:

1. Push your repository to GitHub.
2. Confirm `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` match your release tag (currently `0.5.0`).
3. Tag and push a release:
   ```powershell
   git tag v0.5.0
   git push origin v0.5.0
   ```
4. The workflow runs TypeScript checks (`bunx tsc --noEmit`), ESLint, unit tests (`node:test`), builds the Next.js standalone server (`bun run build`), runs `node scripts/prepare-sidecar.mjs`, downloads and bundles Windows x64 `node.exe`, compiles the Tauri 2 NSIS installer (`Project-Cortex-Setup-x64.exe`), assembles the Portable ZIP (`Project-Cortex-Portable-x64.zip`), optionally signs if `WINDOWS_CERT_PFX_BASE64` + `WINDOWS_CERT_PASSWORD` secrets exist, emits `.sha256` checksums + `release-metadata.json`, uploads artifacts, and publishes a versioned GitHub Release without overwriting existing tags.

## Automatic Release Discovery in the Distribution UI

The distribution panel calls `GET /api/release/latest`. Configure any one of these on your web host:

- `CORTEX_RELEASE_METADATA_URL` — direct HTTPS URL to `release-metadata.json`
- `CORTEX_GITHUB_REPO` — e.g. `my-org/project-cortex` (plus optional server-only `CORTEX_GITHUB_TOKEN` for private repositories — never put tokens in `NEXT_PUBLIC_` vars)
- Or explicit fallback vars: `NEXT_PUBLIC_CORTEX_RELEASE_URL`, `NEXT_PUBLIC_CORTEX_PORTABLE_URL`, `NEXT_PUBLIC_CORTEX_SHA256`, `NEXT_PUBLIC_CORTEX_INSTALLER_SIZE`, `NEXT_PUBLIC_CORTEX_INSTALLER_SIGNED`

If none are published yet, both download buttons stay honestly disabled.

## Manual Local Build on Windows 11

Prerequisites:
- Windows 11 (64-bit) with WebView2 Runtime
- Visual Studio Build Tools 2022 (**Desktop development with C++**)
- Rust stable MSVC (`rustup target add x86_64-pc-windows-msvc`)
- Bun (`https://bun.sh`) + Node.js 22 LTS
- Tauri CLI v2 (`cargo install tauri-cli --version "^2" --locked`)

```powershell
bun install --frozen-lockfile
bunx tsc --noEmit
bun run lint
bunx tsx --test lib/cognitive/controller.test.ts lib/setup/setup.test.ts lib/training/training.test.ts
bun run build
node scripts/prepare-sidecar.mjs
cargo tauri build --target x86_64-pc-windows-msvc --bundles nsis
```

## Windows 11 Verification Checklist

1. Install `Project-Cortex-Setup-x64.exe` on a clean Windows 11 machine (without Node.js preinstalled).
2. Verify Start Menu shortcut launches the splash screen, waits for `/api/health` on `127.0.0.1:<port>`, and loads the full UI.
3. Verify `%APPDATA%\ProjectCortex\.cortex-data\cortex.db` is created and persists across restart and upgrade.
4. Test with Ollama absent (honestly shows Offline / blocks `START TRAINING`) and with Ollama running (`127.0.0.1:11434`).
5. Test Pause, Resume, Stop, and Emergency Stop (verify immediate latch and clean worker termination).
6. Extract `Project-Cortex-Portable-x64.zip`, run `Launch-Portable.bat`, and confirm data stays isolated under `.\data\.cortex-data`.
7. Uninstall installed build and confirm `%APPDATA%\ProjectCortex\.cortex-data` is preserved.
