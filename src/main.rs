#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod mobile_server;
mod nutrition;

use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Default)]
struct SavedWindowBounds {
    normal_rect: Option<(i32, i32, i32, i32)>,
    is_workarea_max: bool,
}

static WIN_STATE: std::sync::OnceLock<Mutex<SavedWindowBounds>> = std::sync::OnceLock::new();

fn win_state() -> &'static Mutex<SavedWindowBounds> {
    WIN_STATE.get_or_init(|| Mutex::new(SavedWindowBounds::default()))
}

#[cfg(windows)]
fn focus_existing_instance_if_running() -> bool {
    extern "system" {
        fn CreateMutexW(
            attrs: *const std::ffi::c_void,
            initial_owner: i32,
            name: *const u16,
        ) -> *mut std::ffi::c_void;
        fn GetLastError() -> u32;
        fn FindWindowW(class_name: *const u16, window_name: *const u16) -> *mut std::ffi::c_void;
        fn ShowWindow(hwnd: *mut std::ffi::c_void, cmd_show: i32) -> i32;
        fn SetForegroundWindow(hwnd: *mut std::ffi::c_void) -> i32;
    }
    const ERROR_ALREADY_EXISTS: u32 = 183;
    const SW_RESTORE: i32 = 9;
    let mutex_name: Vec<u16> = "Global\\VektorTrainingSingleInstance\0"
        .encode_utf16()
        .collect();
    let title: Vec<u16> = "Vektor\0".encode_utf16().collect();
    unsafe {
        let handle = CreateMutexW(std::ptr::null(), 1, mutex_name.as_ptr());
        if !handle.is_null() && GetLastError() == ERROR_ALREADY_EXISTS {
            let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
            if !hwnd.is_null() {
                ShowWindow(hwnd, SW_RESTORE);
                SetForegroundWindow(hwnd);
            }
            return true;
        }
    }
    false
}

#[cfg(not(windows))]
fn focus_existing_instance_if_running() -> bool {
    false
}

#[cfg(windows)]
#[allow(dead_code)]
mod win32_win {
    use std::ffi::c_void;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    pub struct Rect {
        pub left: i32,
        pub top: i32,
        pub right: i32,
        pub bottom: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    extern "system" {
        fn MonitorFromWindow(hwnd: *mut c_void, dw_flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(hmonitor: *mut c_void, lpmi: *mut MonitorInfo) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn GetClientRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn ClientToScreen(hwnd: *mut c_void, lp_point: *mut Point) -> i32;
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn SetWindowPos(
            hwnd: *mut c_void,
            hwnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *mut c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    pub fn get_outer_rect(window: &tauri::Window) -> Option<(i32, i32, i32, i32)> {
        let hwnd = window.hwnd().ok()?.0;
        let mut r = Rect::default();
        unsafe {
            if GetWindowRect(hwnd, &mut r) != 0 {
                return Some((r.left, r.top, (r.right - r.left).max(380), (r.bottom - r.top).max(620)));
            }
        }
        None
    }

    fn get_visible_insets(hwnd: *mut c_void) -> (i32, i32, i32, i32) {
        let mut win = Rect::default();
        let mut cli = Rect::default();
        unsafe {
            if GetWindowRect(hwnd, &mut win) == 0 || GetClientRect(hwnd, &mut cli) == 0 {
                return (0, 0, 0, 0);
            }
            let mut tl = Point { x: cli.left, y: cli.top };
            let mut br = Point { x: cli.right, y: cli.bottom };
            if ClientToScreen(hwnd, &mut tl) != 0 && ClientToScreen(hwnd, &mut br) != 0 {
                let mut left_pad = (tl.x - win.left).max(0);
                let mut top_pad = (tl.y - win.top).max(0);
                let mut right_pad = (win.right - br.x).max(0);
                let mut bottom_pad = (win.bottom - br.y).max(0);

                let mut ext = Rect::default();
                let hr = DwmGetWindowAttribute(
                    hwnd,
                    DWMWA_EXTENDED_FRAME_BOUNDS,
                    &mut ext as *mut Rect as *mut c_void,
                    std::mem::size_of::<Rect>() as u32,
                );
                if hr == 0 {
                    left_pad = left_pad.max((ext.left - win.left).max(0));
                    top_pad = top_pad.max((ext.top - win.top).max(0));
                    right_pad = right_pad.max((win.right - ext.right).max(0));
                    bottom_pad = bottom_pad.max((win.bottom - ext.bottom).max(0));
                }
                return (left_pad, top_pad, right_pad, bottom_pad);
            }
        }
        (0, 0, 0, 0)
    }

    pub fn get_monitor_rects(window: &tauri::Window) -> Option<(Rect, Rect)> {
        let hwnd = window.hwnd().ok()?.0;
        unsafe {
            let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if hmon.is_null() {
                return None;
            }
            let mut info = MonitorInfo {
                cb_size: std::mem::size_of::<MonitorInfo>() as u32,
                rc_monitor: Rect::default(),
                rc_work: Rect::default(),
                dw_flags: 0,
            };
            if GetMonitorInfoW(hmon, &mut info) != 0 {
                return Some((info.rc_work, info.rc_monitor));
            }
        }
        None
    }

    pub fn set_visible_bounds(window: &tauri::Window, target: Rect) -> bool {
        let Ok(hwnd_wrap) = window.hwnd() else { return false };
        let hwnd = hwnd_wrap.0;
        let (pl, pt, pr, pb) = get_visible_insets(hwnd);
        let x = target.left - pl;
        let y = target.top - pt;
        let w = (target.right - target.left).max(380) + pl + pr;
        let h = (target.bottom - target.top).max(620) + pt + pb;
        unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                x,
                y,
                w,
                h,
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            ) != 0
        }
    }

    pub fn set_outer_rect(window: &tauri::Window, x: i32, y: i32, w: i32, h: i32) {
        if let Ok(hwnd_wrap) = window.hwnd() {
            unsafe {
                SetWindowPos(
                    hwnd_wrap.0,
                    std::ptr::null_mut(),
                    x,
                    y,
                    w.max(380),
                    h.max(620),
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        }
    }

    pub fn restore_under_cursor(window: &tauri::Window, w: i32, h: i32) {
        if let Ok(hwnd_wrap) = window.hwnd() {
            let mut pt = Point::default();
            unsafe {
                if GetCursorPos(&mut pt) != 0 {
                    let nw = w.max(380);
                    let nh = h.max(620);
                    let nx = pt.x - nw / 2;
                    let ny = (pt.y - 16).max(0);
                    SetWindowPos(
                        hwnd_wrap.0,
                        std::ptr::null_mut(),
                        nx,
                        ny,
                        nw,
                        nh,
                        SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                    );
                }
            }
        }
    }
}

fn data_dir() -> PathBuf {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Vektor");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn save_file() -> PathBuf {
    data_dir().join("vektor_state.json")
}

#[tauri::command]
fn load_state() -> Result<Value, String> {
    let path = save_file();
    let data = if path.is_file() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
    } else {
        None
    };
    Ok(json!({
        "ok": true,
        "state": data,
        "save_path": path.to_string_lossy().to_string(),
        "mobile": mobile_server::get_mobile_server_status(),
    }))
}

#[tauri::command]
fn save_state(state: Value) -> Result<Value, String> {
    let pretty = serde_json::to_string_pretty(&state)
        .map_err(|e| format!("Failed to serialize state: {e}"))?;
    fs::write(save_file(), pretty).map_err(|e| format!("Failed to save state: {e}"))?;
    Ok(json!({ "ok": true }))
}

#[tauri::command]
fn start_mobile_sync() -> Value {
    mobile_server::start_mobile_server(save_file())
}

#[tauri::command]
fn stop_mobile_sync() -> Value {
    mobile_server::stop_mobile_server()
}

#[tauri::command]
fn get_mobile_sync_status() -> Value {
    mobile_server::get_mobile_server_status()
}

#[tauri::command]
async fn get_grocery_deals(force_refresh: Option<bool>) -> Result<Value, String> {
    let force = force_refresh.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || nutrition::fetch_nl_weekly_deals(force))
        .await
        .map_err(|e| format!("Deals task error: {e}"))?
}

#[tauri::command]
async fn find_nearby_stores(query: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || nutrition::find_nearby_stores(&query))
        .await
        .map_err(|e| format!("Store locator error: {e}"))?
}

#[tauri::command]
fn open_url(url: String) -> Result<Value, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Only http/https links can be opened.".to_string());
    }
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(trimmed).spawn();
    }
    Ok(json!({ "ok": true }))
}

#[tauri::command]
fn window_minimize(window: tauri::Window) {
    let _ = window.minimize();
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window) -> Value {
    if window.is_fullscreen().unwrap_or(false) {
        let _ = window.set_fullscreen(false);
        return json!({ "maximized": false, "fullscreen": false });
    }

    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
        json!({ "maximized": false, "fullscreen": false })
    } else {
        let _ = window.maximize();
        json!({ "maximized": true, "fullscreen": false })
    }
}

#[tauri::command]
fn window_toggle_fullscreen(window: tauri::Window) -> Value {
    let is_fs = window.is_fullscreen().unwrap_or(false);
    let next_fs = !is_fs;
    if next_fs {
        #[cfg(windows)]
        if let Ok(mut st) = win_state().lock() {
            if !st.is_workarea_max {
                if let Some(rect) = win32_win::get_outer_rect(&window) {
                    st.normal_rect = Some(rect);
                }
            }
            st.is_workarea_max = false;
        }
        let _ = window.set_fullscreen(true);
    } else {
        let _ = window.set_fullscreen(false);
        #[cfg(windows)]
        if let Ok(st) = win_state().lock() {
            if let Some((x, y, w, h)) = st.normal_rect {
                win32_win::set_outer_rect(&window, x, y, w, h);
            }
        }
    }
    json!({ "maximized": next_fs, "fullscreen": next_fs })
}

#[tauri::command]
fn window_close(window: tauri::Window) {
    let _ = window.close();
}

#[tauri::command]
fn window_start_drag(window: tauri::Window) {
    #[cfg(windows)]
    if let Ok(mut st) = win_state().lock() {
        if st.is_workarea_max {
            st.is_workarea_max = false;
            if let Some((_, _, w, h)) = st.normal_rect {
                win32_win::restore_under_cursor(&window, w, h);
            }
        }
    }
    let _ = window.start_dragging();
}

fn main() {
    if focus_existing_instance_if_running() {
        return;
    }

    let _ = tauri::Builder::default()
        .setup(|app| {
            #[cfg(windows)]
            {
                use tauri::Manager as _;
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings4;
                use windows_core::Interface as _;
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.with_webview(|wv| unsafe {
                        if let Ok(core) = wv.controller().CoreWebView2() {
                            if let Ok(settings) = core.Settings() {
                                if let Ok(s4) = settings.cast::<ICoreWebView2Settings4>() {
                                    let _ = s4.SetIsGeneralAutofillEnabled(false);
                                    let _ = s4.SetIsPasswordAutosaveEnabled(false);
                                }
                            }
                        }
                    });
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_state,
            save_state,
            start_mobile_sync,
            stop_mobile_sync,
            get_mobile_sync_status,
            get_grocery_deals,
            find_nearby_stores,
            open_url,
            window_minimize,
            window_toggle_maximize,
            window_toggle_fullscreen,
            window_close,
            window_start_drag,
        ])
        .run(tauri::generate_context!());
}
