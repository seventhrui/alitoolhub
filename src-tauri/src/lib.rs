use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::Manager;
use tauri_plugin_shell::ShellExt;

const SIDECAR_BASE_URL: &str = "http://127.0.0.1:3721";
const HEALTH_CHECK_INTERVAL_SECS: u64 = 10;
const MAX_RESTART_ATTEMPTS: u32 = 5;

// API 响应结构
#[derive(Debug, Serialize, Deserialize)]
pub struct ApiResponse<T> {
    pub success: bool,
    pub data: Option<T>,
    pub error: Option<String>,
}

// Sidecar 状态
pub struct SidecarState {
    pub started: Mutex<bool>,
    pub restart_count: Mutex<u32>,
    // 上次重启尝试时间，超过冷却期后重置重启计数，避免永久卡死
    pub last_restart_attempt: Mutex<std::time::Instant>,
}

// 重启计数冷却期：超过该时间后重置计数，允许继续重启
const RESTART_COUNT_RESET_SECS: u64 = 60;

// 通用代理请求命令（带重试）
#[tauri::command]
async fn proxy_request(
    app: tauri::AppHandle,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<serde_json::Value, String> {
    let url = format!("{}{}", SIDECAR_BASE_URL, path);

    // 尝试发送请求，如果 sidecar 不可用则等待重启后重试
    for attempt in 0..3 {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|e| e.to_string())?;

        let request = match method.to_uppercase().as_str() {
            "GET" => client.get(&url),
            "POST" => client.post(&url),
            "PUT" => client.put(&url),
            "DELETE" => client.delete(&url),
            _ => return Err(format!("Unsupported method: {}", method)),
        };

        let request = if let Some(ref body_str) = body {
            request
                .header("Content-Type", "application/json")
                .body(body_str.clone())
        } else {
            request
        };

        match request.send().await {
            Ok(response) => {
                let json: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
                return Ok(json);
            }
            Err(e) => {
                if e.is_connect() || e.is_timeout() {
                    // Sidecar 不可用，尝试等待重启
                    eprintln!(
                        "Sidecar unavailable (attempt {}): {}",
                        attempt + 1,
                        e
                    );
                    if attempt < 2 {
                        // 触发 sidecar 重启
                        ensure_sidecar_running(&app).await;
                        // 等待 sidecar 恢复
                        tokio::time::sleep(tokio::time::Duration::from_millis(1000)).await;
                        continue;
                    }
                }
                return Err(format!("请求失败: {}", e));
            }
        }
    }

    Err("Request failed after retries".to_string())
}

// 检查 sidecar 健康状态
#[tauri::command]
async fn check_sidecar_health() -> Result<bool, String> {
    let url = format!("{}/health", SIDECAR_BASE_URL);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(3))
        .build()
        .map_err(|e| e.to_string())?;

    match client.get(&url).send().await {
        Ok(response) => Ok(response.status().is_success()),
        Err(_) => Ok(false),
    }
}

// 确保 sidecar 正在运行
async fn ensure_sidecar_running(app: &tauri::AppHandle) {
    let health_url = format!("{}/health", SIDECAR_BASE_URL);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(2))
        .build()
        .unwrap();

    // 检查是否已经在运行
    if let Ok(response) = client.get(&health_url).send().await {
        if response.status().is_success() {
            return; // 已经运行
        }
    }

    // 检查重启次数限制（立即释放锁）
    let current_count = {
        let state = app.state::<SidecarState>();
        let mut restart_count = state.restart_count.lock().unwrap();
        let mut last_attempt = state.last_restart_attempt.lock().unwrap();
        // 超过冷却期后重置计数，防止因端口被占用等原因导致的永久无法重启
        if last_attempt.elapsed().as_secs() > RESTART_COUNT_RESET_SECS {
            *restart_count = 0;
        }
        if *restart_count >= MAX_RESTART_ATTEMPTS {
            eprintln!("Sidecar restart limit reached, will retry again after cooldown");
            *last_attempt = std::time::Instant::now();
            return;
        }
        *restart_count += 1;
        *last_attempt = std::time::Instant::now();
        *restart_count
    };

    println!("Restarting sidecar (attempt {})...", current_count);

    let shell = app.shell();
    let sidecar_path = if cfg!(dev) {
        "../sidecar/index.js"
    } else {
        "sidecar/index.js"
    };

    match shell.command("node").args([sidecar_path]).spawn() {
        Ok((_rx, _child)) => {
            println!("Sidecar process restarted");
            // 等待启动
            for _ in 0..20 {
                tokio::time::sleep(tokio::time::Duration::from_millis(200)).await;
                if let Ok(response) = client.get(&health_url).send().await {
                    if response.status().is_success() {
                        println!("Sidecar is ready after restart");
                        // 重置重启计数（立即释放锁）
                        let state = app.state::<SidecarState>();
                        *state.restart_count.lock().unwrap() = 0;
                        return;
                    }
                }
            }
        }
        Err(e) => {
            eprintln!("Failed to restart sidecar: {}", e);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(SidecarState {
            started: Mutex::new(false),
            restart_count: Mutex::new(0),
            last_restart_attempt: Mutex::new(std::time::Instant::now()),
        })
        .setup(|app| {
            let app_handle = app.handle().clone();

            // 启动 sidecar
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;
                ensure_sidecar_running(&app_handle).await;
            });

            // 定期健康检查 + 自动重启
            let app_handle_monitor = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(tokio::time::Duration::from_secs(
                        HEALTH_CHECK_INTERVAL_SECS,
                    ))
                    .await;

                    let health_url = format!("{}/health", SIDECAR_BASE_URL);
                    let client = reqwest::Client::builder()
                        .timeout(std::time::Duration::from_secs(3))
                        .build()
                        .unwrap();

                    let healthy = match client.get(&health_url).send().await {
                        Ok(response) => response.status().is_success(),
                        Err(_) => false,
                    };

                    if !healthy {
                        eprintln!("Sidecar health check failed, attempting restart...");
                        ensure_sidecar_running(&app_handle_monitor).await;
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![proxy_request, check_sidecar_health])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
