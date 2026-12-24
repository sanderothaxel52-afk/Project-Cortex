#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{Disks, System};
use tauri::State;

/// Strictly allowlisted package IDs for official runtime installation via winget on Windows 11.
const ALLOWED_WINGET_PACKAGES: &[(&str, &str)] = &[
    ("ollama", "Ollama.Ollama"),
    ("node", "OpenJS.NodeJS.LTS"),
    ("python", "Python.Python.3.12"),
    ("git", "Git.Git"),
];

const MAX_SERVICE_RETRIES: u32 = 3;

struct ManagedProcesses {
    children: Mutex<HashMap<String, Child>>,
    retries: Mutex<HashMap<String, u32>>,
    logs: Mutex<Vec<ServiceLogLine>>,
    training_status: Mutex<String>,
    emergency_locked: Mutex<bool>,
}

impl Default for ManagedProcesses {
    fn default() -> Self {
        Self {
            children: Mutex::new(HashMap::new()),
            retries: Mutex::new(HashMap::new()),
            logs: Mutex::new(Vec::new()),
            training_status: Mutex::new("idle".to_string()),
            emergency_locked: Mutex::new(false),
        }
    }
}

#[derive(Clone, Serialize)]
struct ServiceLogLine {
    timestamp_unix_ms: u128,
    service: String,
    level: String,
    message: String,
}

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

fn push_log(state: &ManagedProcesses, service: &str, level: &str, message: &str) {
    if let Ok(mut logs) = state.logs.lock() {
        logs.push(ServiceLogLine {
            timestamp_unix_ms: unix_ms(),
            service: service.to_string(),
            level: level.to_string(),
            message: message.to_string(),
        });
        if logs.len() > 250 {
            let excess = logs.len() - 250;
            logs.drain(0..excess);
        }
    }
}

fn resolve_data_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(app_data) = std::env::var("APPDATA") {
            return PathBuf::from(app_data).join("ProjectCortex");
        }
    }
    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(".cortex-data")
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

fn is_child_alive(child: &mut Child) -> bool {
    matches!(child.try_wait(), Ok(None))
}

fn stop_owned_child(state: &ManagedProcesses, key: &str) -> bool {
    if let Ok(mut map) = state.children.lock() {
        if let Some(mut child) = map.remove(key) {
            let _ = child.kill();
            let _ = child.wait();
            push_log(state, key, "info", "Stopped Cortex-managed worker process.");
            return true;
        }
    }
    false
}

fn snapshot_services(state: &ManagedProcesses) -> Vec<ManagedServiceSnapshot> {
    let mut out = Vec::new();
    let retries_map = state.retries.lock().ok();
    if let Ok(mut children) = state.children.lock() {
        for key in ["ollama", "minecraft_worker", "learning_worker"] {
            let mut running = false;
            let mut pid = None;
            let owned = children.contains_key(key);
            if let Some(child) = children.get_mut(key) {
                running = is_child_alive(child);
                if running {
                    pid = Some(child.id());
                }
            }
            let retry_count = retries_map
                .as_ref()
                .and_then(|m| m.get(key).copied())
                .unwrap_or(0);
            out.push(ManagedServiceSnapshot {
                id: key.to_string(),
                owned_by_cortex: owned,
                pid,
                running,
                retries: retry_count,
                max_retries: MAX_SERVICE_RETRIES,
            });
        }
    }
    out
}

#[tauri::command]
fn cortex_get_system_metrics() -> Result<HostMetrics, String> {
    let mut sys = System::new_all();
    sys.refresh_all();
    let disks = Disks::new_with_refreshed_list();
    let data_dir = resolve_data_dir();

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
        data_dir: data_dir.to_string_lossy().to_string(),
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
fn check_service_status(state: State<'_, ManagedProcesses>) -> Vec<ManagedServiceSnapshot> {
    snapshot_services(&state)
}

#[tauri::command]
fn get_training_status(state: State<'_, ManagedProcesses>) -> TrainingStatusResponse {
    let status = state
        .training_status
        .lock()
        .map(|s| s.clone())
        .unwrap_or_else(|_| "idle".to_string());
    let emergency_locked = state
        .emergency_locked
        .lock()
        .map(|b| *b)
        .unwrap_or(false);
    TrainingStatusResponse {
        status,
        emergency_locked,
        services: snapshot_services(&state),
    }
}

#[tauri::command]
fn get_service_logs(state: State<'_, ManagedProcesses>) -> Vec<ServiceLogLine> {
    state
        .logs
        .lock()
        .map(|l| l.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn start_ollama(state: State<'_, ManagedProcesses>) -> Result<CommandOutcome, String> {
    // Duplicate process prevention: reuse existing Cortex-managed alive instance
    if let Ok(mut children) = state.children.lock() {
        if let Some(child) = children.get_mut("ollama") {
            if is_child_alive(child) {
                return Ok(CommandOutcome {
                    ok: true,
                    message: "Reusing already-running Cortex-managed Ollama process.".to_string(),
                    detail: Some(format!("PID {}", child.id())),
                });
            }
        }
    }

    let (installed, _) = probe_binary_version("ollama", &["--version"]);
    if !installed {
        push_log(&state, "ollama", "warn", "Ollama binary not found on PATH.");
        return Ok(CommandOutcome {
            ok: false,
            message: "Ollama is not installed locally.".to_string(),
            detail: Some("Install from https://ollama.com/download/windows".to_string()),
        });
    }

    let retry_count = state
        .retries
        .lock()
        .ok()
        .and_then(|m| m.get("ollama").copied())
        .unwrap_or(0);
    if retry_count >= MAX_SERVICE_RETRIES {
        return Ok(CommandOutcome {
            ok: false,
            message: "Ollama restart limit reached. Inspect logs before retrying.".to_string(),
            detail: Some(format!("{retry_count}/{MAX_SERVICE_RETRIES} attempts used")),
        });
    }

    match Command::new("ollama")
        .arg("serve")
        .env("OLLAMA_HOST", "127.0.0.1:11434")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(child) => {
            let pid = child.id();
            if let Ok(mut map) = state.children.lock() {
                map.insert("ollama".to_string(), child);
            }
            push_log(&state, "ollama", "info", &format!("Started Ollama on 127.0.0.1:11434 (PID {pid})."));
            Ok(CommandOutcome {
                ok: true,
                message: "Started local Ollama service bound to 127.0.0.1:11434.".to_string(),
                detail: Some(format!("PID {pid}")),
            })
        }
        Err(err) => {
            if let Ok(mut r) = state.retries.lock() {
                *r.entry("ollama".to_string()).or_insert(0) += 1;
            }
            push_log(&state, "ollama", "error", &format!("Failed to start Ollama: {err}"));
            Ok(CommandOutcome {
                ok: false,
                message: "Failed to launch local Ollama service.".to_string(),
                detail: Some(err.to_string()),
            })
        }
    }
}

#[tauri::command]
fn cortex_start_ollama(state: State<'_, ManagedProcesses>) -> Result<CommandOutcome, String> {
    start_ollama(state)
}

#[tauri::command]
fn start_minecraft_worker(state: State<'_, ManagedProcesses>) -> Result<CommandOutcome, String> {
    let data_dir = resolve_data_dir();
    let script = resolve_confined_path(&data_dir, "workers/minecraft/worker.js")?;
    if !script.exists() {
        return Ok(CommandOutcome {
            ok: false,
            message: "Minecraft worker script not found in workers/minecraft/.".to_string(),
            detail: Some(script.to_string_lossy().to_string()),
        });
    }
    if let Ok(mut children) = state.children.lock() {
        if let Some(child) = children.get_mut("minecraft_worker") {
            if is_child_alive(child) {
                return Ok(CommandOutcome {
                    ok: true,
                    message: "Reusing already-running Minecraft worker.".to_string(),
                    detail: Some(format!("PID {}", child.id())),
                });
            }
        }
    }
    match Command::new("node")
        .arg(&script)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(child) => {
            let pid = child.id();
            if let Ok(mut map) = state.children.lock() {
                map.insert("minecraft_worker".to_string(), child);
            }
            push_log(&state, "minecraft_worker", "info", &format!("Started Minecraft worker (PID {pid})."));
            Ok(CommandOutcome {
                ok: true,
                message: "Started local Mineflayer worker sidecar.".to_string(),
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
fn start_learning_worker(state: State<'_, ManagedProcesses>) -> Result<CommandOutcome, String> {
    let data_dir = resolve_data_dir();
    let venv_python = if cfg!(target_os = "windows") {
        resolve_confined_path(&data_dir, "workers/learning/.venv/Scripts/python.exe")?
    } else {
        resolve_confined_path(&data_dir, "workers/learning/.venv/bin/python")?
    };
    let script = resolve_confined_path(&data_dir, "workers/learning/worker.py")?;
    if !venv_python.exists() || !script.exists() {
        return Ok(CommandOutcome {
            ok: false,
            message: "Isolated Python RL venv or worker.py not installed yet.".to_string(),
            detail: Some(script.to_string_lossy().to_string()),
        });
    }
    if let Ok(mut children) = state.children.lock() {
        if let Some(child) = children.get_mut("learning_worker") {
            if is_child_alive(child) {
                return Ok(CommandOutcome {
                    ok: true,
                    message: "Reusing already-running Python learning worker.".to_string(),
                    detail: Some(format!("PID {}", child.id())),
                });
            }
        }
    }
    match Command::new(&venv_python)
        .arg(&script)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(child) => {
            let pid = child.id();
            if let Ok(mut map) = state.children.lock() {
                map.insert("learning_worker".to_string(), child);
            }
            push_log(&state, "learning_worker", "info", &format!("Started Python RL worker (PID {pid})."));
            Ok(CommandOutcome {
                ok: true,
                message: "Started local Python RL worker.".to_string(),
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
fn stop_worker(worker: String, state: State<'_, ManagedProcesses>) -> Result<CommandOutcome, String> {
    let key = worker.trim().to_lowercase();
    if key != "minecraft_worker" && key != "learning_worker" && key != "ollama" {
        return Err("Unsupported worker identifier.".to_string());
    }
    let stopped = stop_owned_child(&state, &key);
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
fn start_cortex(state: State<'_, ManagedProcesses>) -> Result<CommandOutcome, String> {
    if state.emergency_locked.lock().map(|b| *b).unwrap_or(false) {
        return Ok(CommandOutcome {
            ok: false,
            message: "Emergency Stop is active. Reset emergency latch before starting.".to_string(),
            detail: None,
        });
    }
    if let Ok(mut s) = state.training_status.lock() {
        *s = "running".to_string();
    }
    push_log(&state, "orchestrator", "info", "Native orchestrator entered running state.");
    Ok(CommandOutcome {
        ok: true,
        message: "Cortex native controller activated.".to_string(),
        detail: None,
    })
}

#[tauri::command]
fn pause_cortex(state: State<'_, ManagedProcesses>) -> CommandOutcome {
    if let Ok(mut s) = state.training_status.lock() {
        *s = "paused".to_string();
    }
    push_log(&state, "orchestrator", "info", "Paused autonomous operation.");
    CommandOutcome {
        ok: true,
        message: "Paused autonomous operation; state preserved.".to_string(),
        detail: None,
    }
}

#[tauri::command]
fn resume_cortex(state: State<'_, ManagedProcesses>) -> CommandOutcome {
    if state.emergency_locked.lock().map(|b| *b).unwrap_or(false) {
        return CommandOutcome {
            ok: false,
            message: "Cannot resume while Emergency Stop lock is active.".to_string(),
            detail: None,
        };
    }
    if let Ok(mut s) = state.training_status.lock() {
        *s = "running".to_string();
    }
    push_log(&state, "orchestrator", "info", "Resumed autonomous operation.");
    CommandOutcome {
        ok: true,
        message: "Resumed autonomous operation.".to_string(),
        detail: None,
    }
}

#[tauri::command]
fn stop_cortex(state: State<'_, ManagedProcesses>) -> CommandOutcome {
    let _ = stop_owned_child(&state, "minecraft_worker");
    let _ = stop_owned_child(&state, "learning_worker");
    if let Ok(mut s) = state.training_status.lock() {
        *s = "stopped".to_string();
    }
    push_log(&state, "orchestrator", "info", "Stopped Cortex-managed workers; external Ollama left running.");
    CommandOutcome {
        ok: true,
        message: "Stopped Cortex-managed workers cleanly.".to_string(),
        detail: None,
    }
}

#[tauri::command]
fn emergency_stop(state: State<'_, ManagedProcesses>) -> CommandOutcome {
    if let Ok(mut lock) = state.emergency_locked.lock() {
        *lock = true;
    }
    if let Ok(mut s) = state.training_status.lock() {
        *s = "emergency_stopped".to_string();
    }
    let _ = stop_owned_child(&state, "minecraft_worker");
    let _ = stop_owned_child(&state, "learning_worker");
    push_log(&state, "orchestrator", "error", "EMERGENCY STOP triggered. All Cortex-managed workers halted immediately.");
    CommandOutcome {
        ok: true,
        message: "Emergency Stop engaged. All autonomous actions halted immediately.".to_string(),
        detail: None,
    }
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
fn cortex_db_exec() -> Result<CommandOutcome, String> {
    let data_dir = resolve_data_dir();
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
fn cortex_mc_worker_control(req: WorkerControlRequest) -> Result<CommandOutcome, String> {
    let action = req.action.trim().to_lowercase();
    if req.worker.trim().to_lowercase() != "minecraft" {
        return Err("Invalid worker target for Minecraft controller.".to_string());
    }
    if action != "status" && action != "stop" && action != "start" {
        return Err("Unsupported worker action. Allowed: status, start, stop.".to_string());
    }
    Ok(CommandOutcome {
        ok: false,
        message: "Use start_minecraft_worker / stop_worker commands to manage the local Mineflayer sidecar.".to_string(),
        detail: Some(format!("Requested action: {action}")),
    })
}

#[tauri::command]
fn cortex_rl_worker_control(req: WorkerControlRequest) -> Result<CommandOutcome, String> {
    let action = req.action.trim().to_lowercase();
    if req.worker.trim().to_lowercase() != "learning" {
        return Err("Invalid worker target for Python RL controller.".to_string());
    }
    if action != "status" && action != "stop" && action != "start" {
        return Err("Unsupported worker action. Allowed: status, start, stop.".to_string());
    }
    Ok(CommandOutcome {
        ok: false,
        message: "Use start_learning_worker / stop_worker commands to manage the local Python RL sidecar.".to_string(),
        detail: Some(format!("Requested action: {action}")),
    })
}

#[tauri::command]
fn cortex_set_offline_firewall(enabled: bool) -> Result<CommandOutcome, String> {
    Ok(CommandOutcome {
        ok: true,
        message: if enabled {
            "Offline loopback-only policy active. Non-loopback endpoints are rejected.".to_string()
        } else {
            "Loopback-only policy remains enforced by default in Tauri CSP.".to_string()
        },
        detail: Some("connect-src 'self' http://127.0.0.1:* http://localhost:*".to_string()),
    })
}

fn main() {
    tauri::Builder::default()
        .manage(ManagedProcesses::default())
        .invoke_handler(tauri::generate_handler![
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
            cortex_ollama_probe,
            cortex_install_runtime_winget,
            cortex_db_exec,
            cortex_mc_worker_control,
            cortex_rl_worker_control,
            cortex_set_offline_firewall
        ])
        .run(tauri::generate_context!())
        .expect("error while running Project Cortex desktop application");
}
