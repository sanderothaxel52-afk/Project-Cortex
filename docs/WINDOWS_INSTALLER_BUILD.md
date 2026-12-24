# Building & Testing Project Cortex on Windows 11 (Option A: Tauri 2 + Bundled Node.js Sidecar)

Project Cortex v`0.5.0` uses **Option A**: a Tauri 2 Windows desktop executable that spawns a **bundled Windows x64 Node.js runtime** running the packaged **Next.js standalone backend** exclusively on `127.0.0.1` (ephemeral free port). Users do **not** need to install Node.js separately.

Ollama, Mineflayer npm dependencies (`workers/minecraft/node_modules`), and Python RL packages (`numpy`, `gymnasium`, `torch`) are **not** bundled in the installer and are installed separately/on demand.

## Automated Build via GitHub Actions (Recommended)

The workflow at `.github/workflows/build-windows.yml` uses the repository's actual lockfile (`bun.lock`) on `windows-latest`:

1. Push your repository to GitHub (`https://github.com/sanderothaxel52-afk/Project-Cortex`).
2. Confirm `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `package.json` match your release tag (currently `0.5.0`).
3. Tag and push a release:
   ```powershell
   git tag v0.5.0
   git push origin v0.5.0
   ```
   (Or trigger the workflow manually in GitHub Actions with `publish_release: true`.)
4. The workflow runs:
   - Icon asset check (`src-tauri/icons/*.png` and `icon.ico`)
   - `bun install --frozen-lockfile`
   - `bunx tsc --noEmit`
   - `bun run lint`
   - `bun test lib/cognitive/controller.test.ts lib/setup/setup.test.ts lib/training/training.test.ts`
   - `bun run build` (Next.js standalone output)
   - `node scripts/prepare-sidecar.mjs` (strips `.cortex-data` and local `.env*` files)
   - Downloads Windows x64 `node.exe` (`22.14.0`) and verifies its SHA-256 against `nodejs.org` `SHASUMS256.txt`
   - `node scripts/prepare-sidecar.mjs --verify-only --require-node`
   - `cargo tauri build --target x86_64-pc-windows-msvc --bundles nsis`
   - Optional Authenticode signing (only if `WINDOWS_CERT_PFX_BASE64` and `WINDOWS_CERT_PASSWORD` secrets exist)
   - Assembles `Project-Cortex-Setup-x64.exe`, `Project-Cortex-Portable-x64.zip`, `.sha256` checksums, and UTF-8 (no BOM) `release-metadata.json`
   - Uploads artifacts and publishes the versioned GitHub Release without overwriting existing tags.

## Release Discovery & Private GitHub Repositories

The distribution panel calls `GET /api/release/latest`. Configure any one of these on your web host:

- `CORTEX_GITHUB_REPO` — e.g. `sanderothaxel52-afk/Project-Cortex`
- `CORTEX_GITHUB_TOKEN` — server-only fine-grained PAT with `Contents: Read` permission (required for private repositories; **never** exposed to browser JavaScript or prefixed with `NEXT_PUBLIC_`). When the repository is private, download buttons automatically stream through `/api/release/download/installer` and `/api/release/download/portable` on the server.
- `CORTEX_RELEASE_METADATA_URL` — direct public HTTPS URL to `release-metadata.json`
- Or explicit fallback vars: `NEXT_PUBLIC_CORTEX_RELEASE_URL`, `NEXT_PUBLIC_CORTEX_PORTABLE_URL`, `NEXT_PUBLIC_CORTEX_PORTABLE_SHA256`, `NEXT_PUBLIC_CORTEX_SHA256`, `NEXT_PUBLIC_CORTEX_SHA256_URL`, `NEXT_PUBLIC_CORTEX_INSTALLER_SIZE`, `NEXT_PUBLIC_CORTEX_INSTALLER_SIGNED`

If no installer release is published or accessible, both download buttons remain honestly disabled.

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
bun test lib/cognitive/controller.test.ts lib/setup/setup.test.ts lib/training/training.test.ts
bun run build
node scripts/prepare-sidecar.mjs
node scripts/prepare-sidecar.mjs --verify-only --require-node
cargo tauri build --target x86_64-pc-windows-msvc --bundles nsis
```

## Windows 11 Verification Checklist

1. Install `Project-Cortex-Setup-x64.exe` on a clean Windows 11 machine (without Node.js preinstalled).
2. Confirm the splash screen waits for `/api/health` on `127.0.0.1:<port>` and transitions into the full UI with no flashed console windows.
3. Confirm `%APPDATA%\ProjectCortex\.cortex-data\cortex.db` and `logs\sidecar.log` are created and persist across restart and upgrade.
4. Test with Ollama absent (honestly shows Offline / blocks `START TRAINING`) and with Ollama running (`127.0.0.1:11434`).
5. Test Pause, Resume, Stop, Emergency Stop, and Emergency Reset (verify immediate latch and clean worker termination).
6. Extract `Project-Cortex-Portable-x64.zip`, run `Launch-Portable.bat`, and confirm data stays isolated under `.\data\.cortex-data`.
7. Uninstall installed build and confirm `%APPDATA%\ProjectCortex\.cortex-data` is preserved.
