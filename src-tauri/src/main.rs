#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{create_dir_all, OpenOptions};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use sysinfo::{Disks, System};
use tauri::{Manager, RunEvent, State};

/// Strictly allowlisted package IDs for official runtime installation via winget on Windows 11.
const ALLOWED_WINGET_PACKAGES: &[(&str, &str)] = &[
    ("ollama", "Ollama.Ollama"),
    ("node", "OpenJS.NodeJS.LTS"),
    ("python", "Python.Python.3.12"),
    ("git", "Git.Git"),
];

const MAX_SERVICE_RETRIES: u32 = 3;
const SIDECAR_STARTUP_TIMEOUT_MS: u64 = 25_000;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn apply_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let raw = path.to_string_lossy();
        if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{stripped}"));
        }
        if let Some(stripped) = raw.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped);
        }
    }
    path
}

fn read_log_tail(path: &Path, max_lines: usize) -> Option<String> {
    let content = std::fs::read_to_string(path).ok()?;
    let lines: Vec<&str> = content.lines().filter(|l| !l.trim().is_empty()).collect();
    if lines.is_empty() {
        return None;
    }
    let start = lines.len().saturating_sub(max_lines);
    Some(lines[start..].join("\n"))
}

#[derive(Clone, Serialize)]
struct ServiceLogLine {
    timestamp_unix_ms: u128,
    service: String,
    level: String,
    message: String,
}

#[derive(Clone, Serialize)]
struct SidecarStatusSnapshot {
    running: bool,
    ready: bool,
    pid: Option<u32>,
    port: Option<u16>,
    url: Option<String>,
    data_dir: String,
    portable_mode: bool,
    restart_count: u32,
    last_error: Option<String>,
    diagnostic_tail: Option<String>,
}

struct ManagedProcesses {
    children: HashMap<String, Child>,
    retries: HashMap<String, u32>,
    logs: Vec<ServiceLogLine>,
    sidecar_child: Option<Child>,
    sidecar_port: Option<u16>,
    sidecar_ready: bool,
    sidecar_error: Option<String>,
    sidecar_restarts: u32,
    data_dir: PathBuf,
    portable_mode: bool,
    resource_root: Option<PathBuf>,
    emergency_locked: bool,
}

impl ManagedProcesses {
    fn new(data_dir: PathBuf, portable_mode: bool, resource_root: Option<PathBuf>) -> Self {
        Self {
            children: HashMap::new(),
            retries: HashMap::new(),
            logs: Vec::new(),
            sidecar_child: None,
            sidecar_port: None,
            sidecar_ready: false,
            sidecar_error: None,
            sidecar_restarts: 0,
            data_dir,
            portable_mode,
            resource_root,
            emergency_locked: false,
        }
    }

    fn log(&mut self, service: &str, level: &str, message: &str) {
        self.logs.push(ServiceLogLine {
            timestamp_unix_ms: unix_ms(),
            service: service.to_string(),
            level: level.to_string(),
            message: message.to_string(),
        });
        if self.logs.len() > 300 {
            let excess = self.logs.len() - 300;
            self.logs.drain(0..excess);
        }
    }
}

type SharedState = Arc<Mutex<ManagedProcesses>>;

#[derive(Serialize)]
struct HostMetrics {
    os_name: String,
    os_version: String,
    arch: String,
    cpu_model: String,
    cpu_cores: usize,
    total_ram_bytes: u64,
    available_ram_bytes: u64,
    disk_total_bytes: Option<u64>,
    disk_free_bytes: Option<u64>,
    data_dir: String,
    captured_at_unix_ms: u128,
}

#[derive(Serialize)]
struct RuntimeProbe {
    id: String,
    installed: bool,
    version: Option<String>,
}

#[derive(Serialize)]
struct ManagedServiceSnapshot {
    id: String,
    owned_by_cortex: bool,
    pid: Option<u32>,
    running: bool,
    retries: u32,
    max_retries: u32,
}

#[derive(Serialize)]
struct TrainingStatusResponse {
    status: String,
    emergency_locked: bool,
    sidecar_url: Option<String>,
    services: Vec<ManagedServiceSnapshot>,
}

#[derive(Serialize)]
struct CommandOutcome {
    ok: bool,
    message: String,
    detail: Option<String>,
}

#[derive(Deserialize)]
struct WorkerControlRequest {
    action: String,
    worker: String,
}

fn unix_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn detect_data_dir() -> (PathBuf, bool) {
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            if exe_dir.join("PORTABLE_MODE").exists() {
                return (exe_dir.join("data").join(".cortex-data"), true);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(app_data) = std::env::var("APPDATA") {
            return (
                PathBuf::from(app_data)
                    .join("ProjectCortex")
                    .join(".cortex-data"),
                false,
            );
        }
    }
    (
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(".cortex-data"),
        false,
    )
}

fn resolve_confined_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = Path::new(relative);
    for comp in rel.components() {
        match comp {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Rejected path outside Project Cortex data directory.".to_string());
            }
            _ => {}
        }
    }
    Ok(root.join(rel))
}

fn validate_loopback_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if !trimmed.starts_with("http://") {
        return Err("Only plain HTTP loopback endpoints are allowed in offline mode.".to_string());
    }
    let after_scheme = &trimmed["http://".len()..];
    let authority = after_scheme.split('/').next().unwrap_or("");
    if authority.contains('@') {
        return Err("Credentials in endpoint URL are rejected.".to_string());
    }
    let host = if authority.starts_with('[') {
        authority
            .split(']')
            .next()
            .map(|h| format!("{h}]"))
            .unwrap_or_default()
    } else {
        authority.split(':').next().unwrap_or("").to_string()
    };
    let lower = host.to_lowercase();
    if lower == "127.0.0.1" || lower == "localhost" || lower == "[::1]" {
        Ok(trimmed.trim_end_matches('/').to_string())
    } else {
        Err(format!(
            "Rejected non-loopback host '{host}'. Project Cortex operates strictly locally."
        ))
    }
}

fn find_free_loopback_port() -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|e| format!("Unable to allocate local loopback port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Unable to inspect allocated port: {e}"))?
        .port();
    drop(listener);
    Ok(port)
}

/// Minimal pure-std HTTP loopback request helper (only connects to 127.0.0.1).
/// Uses HTTP/1.0 so responses are returned without Transfer-Encoding: chunked framing.
fn loopback_http_request(port: u16, method: &str, path: &str, body: Option<&str>, timeout_ms: u64) -> Result<(u16, String), String> {
    let addr = format!("127.0.0.1:{port}").parse().map_err(|e| format!("Invalid address: {e}"))?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(timeout_ms))
        .map_err(|e| format!("Connect failed: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(timeout_ms)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(timeout_ms)));

    let payload = body.unwrap_or("");
    let req = if method == "POST" {
        format!(
            "POST {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
            payload.len()
        )
    } else {
        format!(
            "GET {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        )
    };

    stream.write_all(req.as_bytes()).map_err(|e| format!("Write failed: {e}"))?;
    let mut buf = Vec::new();
    stream.read_to_end(&mut buf).map_err(|e| format!("Read failed: {e}"))?;
    let raw = String::from_utf8_lossy(&buf).to_string();
    let status = raw
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .unwrap_or(0);
    let body_part = raw
        .split_once("\r\n\r\n")
        .map(|(_, b)| b)
        .unwrap_or("")
        .to_string();
    Ok((status, body_part))
}

fn is_child_alive(child: &mut Child) -> bool {
    matches!(child.try_wait(), Ok(None))
}

fn stop_owned_child_map(map: &mut HashMap<String, Child>, key: &str) -> bool {
    if let Some(mut child) = map.remove(key) {
        let _ = child.kill();
        let _ = child.wait();
        return true;
    }
    false
}

fn resolve_resource_candidate(root: &Path, parts: &[&str]) -> Option<PathBuf> {
    let mut direct = root.to_path_buf();
    let mut nested = root.join("resources");
    for p in parts {
        direct.push(p);
        nested.push(p);
    }
    if direct.exists() {
        return Some(strip_windows_verbatim_prefix(direct));
    }
    if nested.exists() {
        return Some(strip_windows_verbatim_prefix(nested));
    }
    None
}

fn resolve_node_binary(resource_root: &Option<PathBuf>) -> PathBuf {
    let bin_name = if cfg!(target_os = "windows") { "node.exe" } else { "node" };
    if let Some(root) = resource_root {
        if let Some(found) = resolve_resource_candidate(root, &["runtime", bin_name]) {
            return found;
        }
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            if let Some(found) = resolve_resource_candidate(exe_dir, &["runtime", bin_name]) {
                return found;
            }
        }
    }
    PathBuf::from(bin_name)
}

fn resolve_server_entry(resource_root: &Option<PathBuf>) -> Option<PathBuf> {
    if let Some(root) = resource_root {
        if let Some(found) = resolve_resource_candidate(root, &["server", "server.js"]) {
            return Some(found);
        }
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            if let Some(found) = resolve_resource_candidate(exe_dir, &["server", "server.js"]) {
                return Some(found);
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let dev_standalone = cwd.join(".next").join("standalone").join("server.js");
        if dev_standalone.exists() {
            return Some(strip_windows_verbatim_prefix(dev_standalone));
        }
    }
    None
}

fn copy_dir_if_missing(src: &Path, dst: &Path) {
    if !src.exists() {
        return;
    }
    let _ = create_dir_all(dst);
    if let Ok(entries) = std::fs::read_dir(src) {
        for entry in entries.flatten() {
            let from = entry.path();
            let to = dst.join(entry.file_name());
            if from.is_dir() {
                copy_dir_if_missing(&from, &to);
            } else if !to.exists() {
                let _ = std::fs::copy(&from, &to);
            }
        }
    }
}

fn provision_bundled_workers(resource_root: &Option<PathBuf>, data_dir: &Path) {
    let target_workers = data_dir.join("workers");
    let _ = create_dir_all(&target_workers);
    if let Some(root) = resource_root {
        if let Some(src) = resolve_resource_candidate(root, &["workers"]) {
            copy_dir_if_missing(&src, &target_workers);
            return;
        }
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            if let Some(src) = resolve_resource_candidate(exe_dir, &["workers"]) {
                copy_dir_if_missing(&src, &target_workers);
                return;
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        copy_dir_if_missing(&cwd.join("workers"), &target_workers);
    }
}

fn spawn_sidecar(shared: SharedState) {
    let (node_bin, server_entry, data_dir, port) = {
        let mut st = match shared.lock() {
            Ok(g) => g,
            Err(_) => return,
        };

        // Duplicate-process prevention: keep healthy existing sidecar
        if let Some(ref mut child) = st.sidecar_child {
            if is_child_alive(child) && st.sidecar_ready {
                return;
            }
        }

        let _ = std::fs::create_dir_all(&st.data_dir);
        provision_bundled_workers(&st.resource_root, &st.data_dir);

        let Some(entry) = resolve_server_entry(&st.resource_root) else {
            st.sidecar_ready = false;
            st.sidecar_error = Some(
                "Bundled Next.js standalone server (resources/server/server.js) was not found."
                    .to_string(),
            );
            st.log("sidecar", "error", "Missing resources/server/server.js.");
            return;
        };

        let port = match find_free_loopback_port() {
            Ok(p) => p,
            Err(err) => {
                st.sidecar_ready = false;
                st.sidecar_error = Some(err.clone());
                st.log("sidecar", "error", &err);
                return;
            }
        };

        let node_bin = resolve_node_binary(&st.resource_root);
        st.sidecar_port = Some(port);
        st.sidecar_ready = false;
        st.sidecar_error = None;
        st.log(
            "sidecar",
            "info",
            &format!("Spawning Node.js sidecar on 127.0.0.1:{port} using {}", node_bin.display()),
        );
        (node_bin, entry, st.data_dir.clone(), port)
    };

    let logs_dir = data_dir.join("logs");
    let _ = create_dir_all(&logs_dir);
    let sidecar_log_path = logs_dir.join("sidecar.log");
    let stdout_cfg = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&sidecar_log_path)
        .map(Stdio::from)
        .unwrap_or_else(|_| Stdio::null());
    let stderr_cfg = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&sidecar_log_path)
        .map(Stdio::from)
        .unwrap_or_else(|_| Stdio::null());

    let server_dir = server_entry.parent().unwrap_or_else(|| Path::new("."));
    let mut cmd = Command::new(&node_bin);
    cmd.arg(&server_entry)
        .current_dir(server_dir)
        .env("HOSTNAME", "127.0.0.1")
        .env("PORT", port.to_string())
        .env("NODE_ENV", "production")
        .env("CORTEX_RUNTIME_MODE", "tauri_sidecar")
        .env("CORTEX_DATA_DIR", &data_dir)
        .stdin(Stdio::null())
        .stdout(stdout_cfg)
        .stderr(stderr_cfg);
    apply_no_window(&mut cmd);

    let spawned = cmd.spawn();

    match spawned {
        Ok(child) => {
            let pid = child.id();
            if let Ok(mut st) = shared.lock() {
                st.sidecar_child = Some(child);
                st.log("sidecar", "info", &format!("Sidecar process started (PID {pid})."));
            }
        }
        Err(err) => {
            if let Ok(mut st) = shared.lock() {
                st.sidecar_error = Some(format!(
                    "Failed to launch Node.js runtime ({}): {err}",
                    node_bin.display()
                ));
                st.log("sidecar", "error", &format!("Spawn failed: {err}"));
            }
            return;
        }
    }

    // Health-check polling thread waiting for real /api/health HTTP 200 (and detecting early crashes)
    std::thread::spawn(move || {
        let start = std::time::Instant::now();
        while start.elapsed().as_millis() < SIDECAR_STARTUP_TIMEOUT_MS as u128 {
            if let Ok(mut st) = shared.lock() {
                if let Some(ref mut child) = st.sidecar_child {
                    if let Ok(Some(exit_status)) = child.try_wait() {
                        let tail = read_log_tail(&sidecar_log_path, 8);
                        let msg = format!(
                            "Bundled Node.js sidecar exited early with status {exit_status}."
                        );
                        st.sidecar_ready = false;
                        st.sidecar_error = Some(match tail {
                            Some(t) => format!("{msg}\n{t}"),
                            None => msg.clone(),
                        });
                        st.log("sidecar", "error", &msg);
                        return;
                    }
                }
            }

            if let Ok((code, body)) = loopback_http_request(port, "GET", "/api/health", None, 1000) {
                if code == 200 && body.contains("\"ok\":true") {
                    if let Ok(mut st) = shared.lock() {
                        st.sidecar_ready = true;
                        st.sidecar_error = None;
                        st.log("sidecar", "info", &format!("Verified /api/health OK on 127.0.0.1:{port}."));
                    }
                    return;
                }
            }
            std::thread::sleep(Duration::from_millis(350));
        }

        if let Ok(mut st) = shared.lock() {
            if !st.sidecar_ready {
                let tail = read_log_tail(&sidecar_log_path, 8);
                let msg = format!(
                    "Timed out after {}s waiting for http://127.0.0.1:{port}/api/health.",
                    SIDECAR_STARTUP_TIMEOUT_MS / 1000
                );
                st.sidecar_error = Some(match tail {
                    Some(t) => format!("{msg}\n{t}"),
                    None => msg,
                });
                st.log("sidecar", "error", "Health check timed out.");
            }
        }
    });
}

fn shutdown_all_owned(shared: &SharedState) {
    if let Ok(mut st) = shared.lock() {
        for key in ["minecraft_worker", "learning_worker"] {
            if stop_owned_child_map(&mut st.children, key) {
                st.log(key, "info", "Stopped Cortex-managed worker during shutdown.");
            }
        }
        if let Some(mut child) = st.sidecar_child.take() {
            let _ = child.kill();
            let _ = child.wait();
            st.sidecar_ready = false;
            st.log("sidecar", "info", "Stopped bundled Node.js sidecar cleanly.");
        }
    }
}

fn proxy_training_control(shared: &SharedState, action: &str, reason: Option<&str>) -> CommandOutcome {
    let port = match shared.lock() {
        Ok(st) => {
            if !st.sidecar_ready {
                return CommandOutcome {
                    ok: false,
                    message: "Local Next.js backend sidecar is not ready yet.".to_string(),
                    detail: st.sidecar_error.clone(),
                };
            }
            st.sidecar_port
        }
        Err(_) => return CommandOutcome { ok: false, message: "State lock error.".to_string(), detail: None },
    };

    let Some(port) = port else {
        return CommandOutcome {
            ok: false,
            message: "Sidecar port unavailable.".to_string(),
            detail: None,
        };
    };

    let payload = if let Some(r) = reason {
        serde_json::json!({ "action": action, "reason": r }).to_string()
    } else {
        serde_json::json!({ "action": action }).to_string()
    };

    match loopback_http_request(port, "POST", "/api/training/control", Some(&payload), 15_000) {
        Ok((status, body)) if (200..300).contains(&status) => CommandOutcome {
            ok: true,
            message: format!("Forwarded '{action}' to local Next.js training orchestrator."),
            detail: Some(body.chars().take(400).collect()),
        },
        Ok((status, body)) => CommandOutcome {
            ok: false,
            message: format!("Backend training controller returned HTTP {status}."),
            detail: Some(body.chars().take(400).collect()),
        },
        Err(err) => CommandOutcome {
            ok: false,
            message: format!("Failed to reach local backend on 127.0.0.1:{port}."),
            detail: Some(err),
        },
    }
}

fn probe_binary_version(bin: &str, args: &[&str]) -> (bool, Option<String>) {
    let output = Command::new(bin)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output();

    match output {
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let version = if !stdout.is_empty() {
                stdout.lines().next().map(|l| l.trim().to_string())
            } else if !stderr.is_empty() {
                stderr.lines().next().map(|l| l.trim().to_string())
            } else {
                None
            };
            (out.status.success() || version.is_some(), version)
        }
        Err(_) => (false, None),
    }
}

fn snapshot_services(st: &mut ManagedProcesses) -> Vec<ManagedServiceSnapshot> {
    let mut out = Vec::new();
    for key in ["ollama", "minecraft_worker", "learning_worker"] {
        let mut running = false;
        let mut pid = None;
        let owned = st.children.contains_key(key);
        if let Some(child) = st.children.get_mut(key) {
            running = is_child_alive(child);
            if running {
                pid = Some(child.id());
            }
        }
        let retries = st.retries.get(key).copied().unwrap_or(0);
        out.push(ManagedServiceSnapshot {
            id: key.to_string(),
            owned_by_cortex: owned,
            pid,
            running,
            retries,
            max_retries: MAX_SERVICE_RETRIES,
        });
    }
    out
}

#[tauri::command]
fn cortex_get_sidecar_endpoint(state: State<'_, SharedState>) -> Result<String, String> {
    let st = state.lock().map_err(|_| "State lock poisoned".to_string())?;
    match (st.sidecar_ready, st.sidecar_port) {
        (true, Some(port)) => Ok(format!("http://127.0.0.1:{port}")),
        _ => Err(st
            .sidecar_error
            .clone()
            .unwrap_or_else(|| "Local sidecar is still initializing.".to_string())),
    }
}

#[tauri::command]
fn cortex_get_sidecar_status(state: State<'_, SharedState>) -> SidecarStatusSnapshot {
    let mut st = match state.lock() {
        Ok(g) => g,
        Err(_) => {
            return SidecarStatusSnapshot {
                running: false,
                ready: false,
                pid: None,
                port: None,
                url: None,
                data_dir: String::new(),
                portable_mode: false,
                restart_count: 0,
                last_error: Some("Internal state lock error.".to_string()),
                diagnostic_tail: None,
            }
        }
    };
    let (running, pid) = if let Some(ref mut child) = st.sidecar_child {
        if is_child_alive(child) {
            (true, Some(child.id()))
        } else {
            (false, None)
        }
    } else {
        (false, None)
    };
    let mut tail_parts: Vec<String> = st
        .logs
        .iter()
        .rev()
        .take(5)
        .map(|l| format!("[{}] {}", l.service, l.message))
        .collect();
    if let Some(file_tail) = read_log_tail(&st.data_dir.join("logs").join("sidecar.log"), 6) {
        tail_parts.push(format!("--- sidecar.log ---\n{file_tail}"));
    }
    let tail = tail_parts.join("\n");

    SidecarStatusSnapshot {
        running,
        ready: st.sidecar_ready && running,
        pid,
        port: st.sidecar_port,
        url: st.sidecar_port.map(|p| format!("http://127.0.0.1:{p}")),
        data_dir: st.data_dir.to_string_lossy().to_string(),
        portable_mode: st.portable_mode,
        restart_count: st.sidecar_restarts,
        last_error: st.sidecar_error.clone(),
        diagnostic_tail: if tail.is_empty() { None } else { Some(tail) },
    }
}

#[tauri::command]
fn cortex_restart_sidecar(state: State<'_, SharedState>) -> CommandOutcome {
    let shared = state.inner().clone();
    if let Ok(mut st) = shared.lock() {
        if let Some(mut child) = st.sidecar_child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        st.sidecar_ready = false;
        st.sidecar_restarts += 1;
        st.log("sidecar", "info", "Restarting bundled Node.js sidecar.");
    }
    spawn_sidecar(shared);
    CommandOutcome {
        ok: true,
        message: "Restarting bundled Node.js sidecar.".to_string(),
        detail: None,
    }
}

#[tauri::command]
fn cortex_get_system_metrics(state: State<'_, SharedState>) -> Result<HostMetrics, String> {
    let mut sys = System::new_all();
    sys.refresh_all();
    let disks = Disks::new_with_refreshed_list();
    let data_dir = state
        .lock()
        .map(|s| s.data_dir.to_string_lossy().to_string())
        .unwrap_or_default();

    let (disk_total, disk_free) = disks
        .list()
        .first()
        .map(|d| (Some(d.total_space()), Some(d.available_space())))
        .unwrap_or((None, None));

    let cpu_model = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown CPU".to_string());

    Ok(HostMetrics {
        os_name: System::name().unwrap_or_else(|| std::env::consts::OS.to_string()),
        os_version: System::os_version().unwrap_or_else(|| "unknown".to_string()),
        arch: std::env::consts::ARCH.to_string(),
        cpu_model,
        cpu_cores: sys.cpus().len().max(1),
        total_ram_bytes: sys.total_memory(),
        available_ram_bytes: sys.available_memory(),
        disk_total_bytes: disk_total,
        disk_free_bytes: disk_free,
        data_dir,
        captured_at_unix_ms: unix_ms(),
    })
}

#[tauri::command]
fn inspect_system() -> Result<Vec<RuntimeProbe>, String> {
    let checks: &[(&str, &str, &[&str])] = &[
        ("ollama", "ollama", &["--version"]),
        ("node", "node", &["--version"]),
        ("npm", "npm", &["--version"]),
        ("python", "python", &["--version"]),
        ("python", "python3", &["--version"]),
        ("git", "git", &["--version"]),
        ("java", "java", &["-version"]),
    ];

    let mut results = Vec::new();
    let mut seen_python = false;
    for (id, bin, args) in checks {
        if *id == "python" && seen_python {
            continue;
        }
        let (installed, version) = probe_binary_version(bin, args);
        if *id == "python" {
            if !installed && *bin == "python" {
                continue;
            }
            seen_python = true;
        }
        results.push(RuntimeProbe {
            id: (*id).to_string(),
            installed,
            version,
        });
    }
    Ok(results)
}

#[tauri::command]
fn cortex_inspect_system() -> Result<Vec<RuntimeProbe>, String> {
    inspect_system()
}

#[tauri::command]
fn check_service_status(state: State<'_, SharedState>) -> Vec<ManagedServiceSnapshot> {
    match state.lock() {
        Ok(mut st) => snapshot_services(&mut st),
        Err(_) => Vec::new(),
    }
}

#[tauri::command]
fn get_training_status(state: State<'_, SharedState>) -> TrainingStatusResponse {
    match state.lock() {
        Ok(mut st) => TrainingStatusResponse {
            status: if st.emergency_locked {
                "emergency_stopped".to_string()
            } else if st.sidecar_ready {
                "ready".to_string()
            } else {
                "starting".to_string()
            },
            emergency_locked: st.emergency_locked,
            sidecar_url: st.sidecar_port.map(|p| format!("http://127.0.0.1:{p}")),
            services: snapshot_services(&mut st),
        },
        Err(_) => TrainingStatusResponse {
            status: "error".to_string(),
            emergency_locked: false,
            sidecar_url: None,
            services: Vec::new(),
        },
    }
}

#[tauri::command]
fn get_service_logs(state: State<'_, SharedState>) -> Vec<ServiceLogLine> {
    state.lock().map(|s| s.logs.clone()).unwrap_or_default()
}

#[tauri::command]
fn start_ollama(state: State<'_, SharedState>) -> Result<CommandOutcome, String> {
    let mut st = state.lock().map_err(|_| "State lock error".to_string())?;
    if let Some(child) = st.children.get_mut("ollama") {
        if is_child_alive(child) {
            return Ok(CommandOutcome {
                ok: true,
                message: "Reusing already-running Cortex-managed Ollama process.".to_string(),
                detail: Some(format!("PID {}", child.id())),
            });
        }
    }
    let (installed, _) = probe_binary_version("ollama", &["--version"]);
    if !installed {
        st.log("ollama", "warn", "Ollama binary not found on PATH.");
        return Ok(CommandOutcome {
            ok: false,
            message: "Ollama is not installed locally.".to_string(),
            detail: Some("Install from https://ollama.com/download/windows".to_string()),
        });
    }
    let retry_count = st.retries.get("ollama").copied().unwrap_or(0);
    if retry_count >= MAX_SERVICE_RETRIES {
        return Ok(CommandOutcome {
            ok: false,
            message: "Ollama restart limit reached.".to_string(),
            detail: None,
        });
    }
    let mut ollama_cmd = Command::new("ollama");
    ollama_cmd
        .arg("serve")
        .env("OLLAMA_HOST", "127.0.0.1:11434")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    apply_no_window(&mut ollama_cmd);
    match ollama_cmd.spawn()
    {
        Ok(child) => {
            let pid = child.id();
            st.children.insert("ollama".to_string(), child);
            st.log("ollama", "info", &format!("Started Ollama on 127.0.0.1:11434 (PID {pid})."));
            Ok(CommandOutcome {
                ok: true,
                message: "Started local Ollama service bound to 127.0.0.1:11434.".to_string(),
                detail: Some(format!("PID {pid}")),
            })
        }
        Err(err) => {
            *st.retries.entry("ollama".to_string()).or_insert(0) += 1;
            st.log("ollama", "error", &format!("Failed to start Ollama: {err}"));
            Ok(CommandOutcome {
                ok: false,
                message: "Failed to launch local Ollama service.".to_string(),
                detail: Some(err.to_string()),
            })
        }
    }
}

#[tauri::command]
fn cortex_start_ollama(state: State<'_, SharedState>) -> Result<CommandOutcome, String> {
    start_ollama(state)
}

#[tauri::command]
fn start_minecraft_worker(state: State<'_, SharedState>) -> Result<CommandOutcome, String> {
    let mut st = state.lock().map_err(|_| "State lock error".to_string())?;
    provision_bundled_workers(&st.resource_root, &st.data_dir);
    let script = resolve_confined_path(&st.data_dir, "workers/minecraft/worker.js")?;
    if !script.exists() {
        return Ok(CommandOutcome {
            ok: false,
            message: "Minecraft worker script missing.".to_string(),
            detail: Some(script.to_string_lossy().to_string()),
        });
    }
    if let Some(child) = st.children.get_mut("minecraft_worker") {
        if is_child_alive(child) {
            return Ok(CommandOutcome {
                ok: true,
                message: "Reusing already-running Minecraft worker.".to_string(),
                detail: Some(format!("PID {}", child.id())),
            });
        }
    }
    let node_bin = resolve_node_binary(&st.resource_root);
    let mut mc_cmd = Command::new(&node_bin);
    mc_cmd
        .arg(&script)
        .env("CORTEX_DATA_DIR", &st.data_dir)
        .env("MC_WORKER_HOST", "127.0.0.1")
        .env("MC_WORKER_PORT", "4101")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    apply_no_window(&mut mc_cmd);
    match mc_cmd.spawn()
    {
        Ok(child) => {
            let pid = child.id();
            st.children.insert("minecraft_worker".to_string(), child);
            st.log("minecraft_worker", "info", &format!("Started Minecraft worker (PID {pid})."));
            Ok(CommandOutcome {
                ok: true,
                message: "Started local Mineflayer worker on 127.0.0.1:4101.".to_string(),
                detail: Some(format!("PID {pid}")),
            })
        }
        Err(err) => Ok(CommandOutcome {
            ok: false,
            message: "Failed to launch Minecraft worker.".to_string(),
            detail: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
fn start_learning_worker(state: State<'_, SharedState>) -> Result<CommandOutcome, String> {
    let mut st = state.lock().map_err(|_| "State lock error".to_string())?;
    provision_bundled_workers(&st.resource_root, &st.data_dir);
    let script = resolve_confined_path(&st.data_dir, "workers/learning/worker.py")?;
    if !script.exists() {
        return Ok(CommandOutcome {
            ok: false,
            message: "Python learning worker script missing.".to_string(),
            detail: Some(script.to_string_lossy().to_string()),
        });
    }
    if let Some(child) = st.children.get_mut("learning_worker") {
        if is_child_alive(child) {
            return Ok(CommandOutcome {
                ok: true,
                message: "Reusing already-running Python learning worker.".to_string(),
                detail: Some(format!("PID {}", child.id())),
            });
        }
    }
    let venv_python = if cfg!(target_os = "windows") {
        resolve_confined_path(&st.data_dir, "workers/learning/.venv/Scripts/python.exe")?
    } else {
        resolve_confined_path(&st.data_dir, "workers/learning/.venv/bin/python")?
    };
    let python_bin = if venv_python.exists() {
        venv_python
    } else {
        PathBuf::from(if cfg!(target_os = "windows") { "python" } else { "python3" })
    };
    let mut rl_cmd = Command::new(&python_bin);
    rl_cmd
        .arg(&script)
        .env("CORTEX_DATA_DIR", &st.data_dir)
        .env("RL_WORKER_HOST", "127.0.0.1")
        .env("RL_WORKER_PORT", "4102")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    apply_no_window(&mut rl_cmd);
    match rl_cmd.spawn()
    {
        Ok(child) => {
            let pid = child.id();
            st.children.insert("learning_worker".to_string(), child);
            st.log("learning_worker", "info", &format!("Started Python RL worker (PID {pid})."));
            Ok(CommandOutcome {
                ok: true,
                message: "Started local Python RL worker on 127.0.0.1:4102.".to_string(),
                detail: Some(format!("PID {pid}")),
            })
        }
        Err(err) => Ok(CommandOutcome {
            ok: false,
            message: "Failed to launch Python RL worker.".to_string(),
            detail: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
fn stop_worker(worker: String, state: State<'_, SharedState>) -> Result<CommandOutcome, String> {
    let key = worker.trim().to_lowercase();
    if key != "minecraft_worker" && key != "learning_worker" && key != "ollama" {
        return Err("Unsupported worker identifier.".to_string());
    }
    let mut st = state.lock().map_err(|_| "State lock error".to_string())?;
    let stopped = stop_owned_child_map(&mut st.children, &key);
    Ok(CommandOutcome {
        ok: true,
        message: if stopped {
            format!("Stopped Cortex-managed {key}.")
        } else {
            format!("No Cortex-managed {key} process was running.")
        },
        detail: None,
    })
}

#[tauri::command]
fn start_cortex(state: State<'_, SharedState>) -> CommandOutcome {
    let shared = state.inner().clone();
    if let Ok(st) = shared.lock() {
        if st.emergency_locked {
            return CommandOutcome {
                ok: false,
                message: "Emergency Stop is active. Reset emergency latch before starting.".to_string(),
                detail: None,
            };
        }
    }
    proxy_training_control(&shared, "start", None)
}

#[tauri::command]
fn pause_cortex(state: State<'_, SharedState>) -> CommandOutcome {
    proxy_training_control(state.inner(), "pause", None)
}

#[tauri::command]
fn resume_cortex(state: State<'_, SharedState>) -> CommandOutcome {
    let shared = state.inner().clone();
    if let Ok(st) = shared.lock() {
        if st.emergency_locked {
            return CommandOutcome {
                ok: false,
                message: "Cannot resume while Emergency Stop lock is active.".to_string(),
                detail: None,
            };
        }
    }
    proxy_training_control(&shared, "resume", None)
}

#[tauri::command]
fn stop_cortex(state: State<'_, SharedState>) -> CommandOutcome {
    let shared = state.inner().clone();
    let res = proxy_training_control(&shared, "stop", None);
    if let Ok(mut st) = shared.lock() {
        let _ = stop_owned_child_map(&mut st.children, "minecraft_worker");
        let _ = stop_owned_child_map(&mut st.children, "learning_worker");
        st.log("orchestrator", "info", "Stopped Cortex-managed workers; external Ollama left running.");
    }
    res
}

#[tauri::command]
fn emergency_stop(state: State<'_, SharedState>) -> CommandOutcome {
    let shared = state.inner().clone();
    // Immediately latch & kill owned workers WITHOUT waiting for sidecar response
    if let Ok(mut st) = shared.lock() {
        st.emergency_locked = true;
        let _ = stop_owned_child_map(&mut st.children, "minecraft_worker");
        let _ = stop_owned_child_map(&mut st.children, "learning_worker");
        st.log("orchestrator", "error", "EMERGENCY STOP engaged immediately in native backend.");
    }
    let _ = proxy_training_control(&shared, "emergency_stop", Some("Native Emergency Stop"));
    CommandOutcome {
        ok: true,
        message: "Emergency Stop engaged. All Cortex-managed workers halted immediately.".to_string(),
        detail: None,
    }
}

#[tauri::command]
fn reset_emergency_stop(state: State<'_, SharedState>) -> CommandOutcome {
    let shared = state.inner().clone();
    let res = proxy_training_control(&shared, "reset_emergency", None);
    if res.ok {
        if let Ok(mut st) = shared.lock() {
            st.emergency_locked = false;
            st.log("orchestrator", "info", "Emergency Stop latch cleared in native backend.");
        }
    }
    res
}

#[tauri::command]
fn cortex_ollama_probe(base_url: Option<String>) -> Result<CommandOutcome, String> {
    let endpoint = validate_loopback_http_url(
        base_url.as_deref().unwrap_or("http://127.0.0.1:11434"),
    )?;
    let (installed, version) = probe_binary_version("ollama", &["--version"]);
    Ok(CommandOutcome {
        ok: installed,
        message: if installed {
            format!("Ollama binary detected for {endpoint}.")
        } else {
            "Ollama binary not found on PATH. Install from https://ollama.com/download/windows.".to_string()
        },
        detail: version,
    })
}

#[tauri::command]
fn cortex_install_runtime_winget(component_id: String) -> Result<CommandOutcome, String> {
    let normalized = component_id.trim().to_lowercase();
    let Some((_, package_id)) = ALLOWED_WINGET_PACKAGES
        .iter()
        .find(|(id, _)| *id == normalized)
    else {
        return Err(format!(
            "Component '{component_id}' is not in the allowlisted official installer catalog."
        ));
    };

    #[cfg(not(target_os = "windows"))]
    {
        let _ = package_id;
        Ok(CommandOutcome {
            ok: false,
            message: "winget installation is only available on Windows 11.".to_string(),
            detail: Some(format!("Target package ID: {package_id}")),
        })
    }

    #[cfg(target_os = "windows")]
    {
        let status = Command::new("winget")
            .args([
                "install",
                "--id",
                package_id,
                "--exact",
                "--source",
                "winget",
                "--accept-package-agreements",
                "--accept-source-agreements",
            ])
            .stdin(Stdio::null())
            .status()
            .map_err(|e| format!("Failed to invoke winget: {e}"))?;

        Ok(CommandOutcome {
            ok: status.success(),
            message: if status.success() {
                format!("Installed {package_id} via Windows Package Manager.")
            } else {
                format!("winget exited with status {status} for {package_id}.")
            },
            detail: None,
        })
    }
}

#[tauri::command]
fn cortex_db_exec(state: State<'_, SharedState>) -> Result<CommandOutcome, String> {
    let data_dir = state.lock().map_err(|_| "State lock error".to_string())?.data_dir.clone();
    std::fs::create_dir_all(&data_dir)
        .map_err(|e| format!("Unable to prepare local data directory: {e}"))?;
    let db_path = resolve_confined_path(&data_dir, "cortex.db")?;
    Ok(CommandOutcome {
        ok: true,
        message: "Local SQLite storage directory verified.".to_string(),
        detail: Some(db_path.to_string_lossy().to_string()),
    })
}

#[tauri::command]
fn cortex_set_offline_firewall(enabled: bool) -> Result<CommandOutcome, String> {
    Ok(CommandOutcome {
        ok: true,
        message: if enabled {
            "Offline loopback-only policy active. Sidecar binds exclusively to 127.0.0.1.".to_string()
        } else {
            "Loopback-only policy remains enforced by default in Tauri CSP.".to_string()
        },
        detail: Some("connect-src 'self' http://127.0.0.1:* http://localhost:*".to_string()),
    })
}

fn main() {
    let (data_dir, portable_mode) = detect_data_dir();
    let shared: SharedState = Arc::new(Mutex::new(ManagedProcesses::new(
        data_dir,
        portable_mode,
        None,
    )));
    let setup_shared = shared.clone();
    let exit_shared = shared.clone();

    let app = tauri::Builder::default()
        .manage(shared)
        .setup(move |app| {
            let res_dir = app.path().resource_dir().ok();
            if let Ok(mut st) = setup_shared.lock() {
                st.resource_root = res_dir;
            }
            spawn_sidecar(setup_shared.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cortex_get_sidecar_endpoint,
            cortex_get_sidecar_status,
            cortex_restart_sidecar,
            cortex_get_system_metrics,
            inspect_system,
            cortex_inspect_system,
            check_service_status,
            get_training_status,
            get_service_logs,
            start_ollama,
            cortex_start_ollama,
            start_minecraft_worker,
            start_learning_worker,
            stop_worker,
            start_cortex,
            pause_cortex,
            resume_cortex,
            stop_cortex,
            emergency_stop,
            reset_emergency_stop,
            cortex_ollama_probe,
            cortex_install_runtime_winget,
            cortex_db_exec,
            cortex_set_offline_firewall
        ])
        .build(tauri::generate_context!())
        .expect("error while building Project Cortex desktop application");

    app.run(move |_handle, event| {
        if let RunEvent::ExitRequested { .. } | RunEvent::Exit = event {
            shutdown_all_owned(&exit_shared);
        }
    });
}
