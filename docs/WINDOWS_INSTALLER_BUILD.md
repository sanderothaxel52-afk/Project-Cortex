# Building the Project Cortex Windows 11 Installer

Project Cortex is designed to run completely locally on Windows 11 with no cloud APIs, telemetry, or bundled LLM weights. The web workbench runs directly via Node.js during development, while the `src-tauri/` crate packages the application into a native Windows 11 NSIS desktop installer.

## Architectural Note

The current workbench uses Next.js App Router API routes (`/api/*`) backed by Node 22's built-in `node:sqlite`. To ship a single desktop binary with Tauri 2:

- The frontend UI (`components/` and `app/`) communicates through `lib/platform/bridge.ts`.
- `src-tauri/src/main.rs` provides strictly allowlisted Rust IPC commands (no arbitrary shell execution, loopback-only URL validation, and a fixed `winget` allowlist for official runtimes).
- User data lives in `%APPDATA%\ProjectCortex\` and is preserved across upgrades and repairs.
- No AI model weights are bundled in the installer. Models are discovered from your local Ollama installation (`http://127.0.0.1:11434`) or downloaded from official Ollama library URLs only when you approve.

## Windows 11 Build Prerequisites

1. **Windows 11 (64-bit)** with WebView2 Runtime (preinstalled on Windows 11).
2. **Visual Studio Build Tools 2022** with the **Desktop development with C++** workload.
3. **Rust toolchain** (`rustup` stable MSVC target: `x86_64-pc-windows-msvc`).
4. **Node.js 22 LTS** (`npm` included).
5. **Tauri CLI v2**:
   ```powershell
   cargo install tauri-cli --version "^2"
   ```

## Step-by-Step Build Commands

Run these commands in PowerShell from the repository root on Windows 11:

```powershell
# 1. Verify frontend dependencies and unit tests
npm ci
npx tsx --test lib/cognitive/controller.test.ts lib/setup/setup.test.ts

# 2. Verify Rust toolchain and Windows target
rustup target add x86_64-pc-windows-msvc
cargo --version
cargo tauri --version

# 3. Export or bundle the frontend assets
# Note: Next.js routes under /app/api/* require a local Node sidecar when packaged.
# If exporting pure static UI assets for Tauri, configure Next.js static export
# or run the Next.js standalone server as a localhost sidecar managed by Tauri.
npm run build

# 4. Build the Windows 11 NSIS desktop installer
cargo tauri build --target x86_64-pc-windows-msvc
```

## Automated Build via GitHub Actions (Recommended)

A ready-to-run Windows 11 CI workflow is included at `.github/workflows/build-windows.yml`.

1. Push your repository to GitHub.
2. Ensure `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` share the target version (currently `0.4.0`).
3. Create and push a matching version tag:
   ```powershell
   git tag v0.4.0
   git push origin v0.4.0
   ```
4. The Windows runner runs unit tests, lint, frontend build, builds the NSIS installer, normalizes the output to `Project-Cortex-Setup-x64.exe`, generates `SHA256SUMS.txt`, optionally signs if `WINDOWS_CERT_PFX_BASE64` and `WINDOWS_CERT_PASSWORD` secrets exist, uploads artifacts, and publishes a versioned GitHub Release (refusing to overwrite an existing tag).
5. Set `NEXT_PUBLIC_CORTEX_RELEASE_URL` (and optional `NEXT_PUBLIC_CORTEX_SHA256_URL` / `NEXT_PUBLIC_CORTEX_SHA256` / `NEXT_PUBLIC_CORTEX_INSTALLER_SIGNED`) in the web deployment to enable the **DOWNLOAD PROJECT CORTEX FOR WINDOWS** button. Until configured, the button stays honestly disabled.

## Output Installer Location (Local Build)

After `cargo tauri build` succeeds, the Windows NSIS installer is written to:

```text
src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\Project Cortex_0.4.0_x64-setup.exe
```

GitHub Actions normalizes and publishes this asset as `Project-Cortex-Setup-x64.exe` alongside `SHA256SUMS.txt`.

## Official Local Runtimes Installed by the Native Setup Center

| Component | Source | Package ID (`winget`) | Required |
| --- | --- | --- | --- |
| Ollama for Windows | https://ollama.com/download/windows | `Ollama.Ollama` | Core |
| Node.js LTS | https://nodejs.org/en/download | `OpenJS.NodeJS.LTS` | Core |
| Python 3.12 | https://www.python.org/downloads/windows/ | `Python.Python.3.12` | Optional (RL worker) |
| Git for Windows | https://git-scm.com/download/win | `Git.Git` | Optional |

## Post-Install Local Data Layout

All user records, memories, backups, worker manifests, and setup logs remain strictly local under:

```text
%APPDATA%\ProjectCortex\
  cortex.db
  backups\
  configuration\cortex-runtime.json
  logs\
  workers\minecraft\package.json
  workers\learning\requirements.txt
```

## Security & Upgrade Guarantees

- **Zero unrestricted shell execution**: Only hardcoded binaries (`ollama`, `node`, `npm`, `python`, `git`, `java`) and allowlisted `winget` package IDs are invoked.
- **Loopback-only CSP & endpoint validation**: Non-loopback URLs are rejected before any request is attempted.
- **Preserved user data**: `allowDowngrades: false` and user-scoped NSIS installation preserve `%APPDATA%\ProjectCortex\` across upgrades.
- **No silent cloud fallback**: If Ollama is missing or offline, Project Cortex stays offline and reports the exact status honestly.
