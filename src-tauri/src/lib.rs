use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[tauri::command]
fn biometric_available() -> bool {
    #[cfg(windows)]
    {
        use windows::Security::Credentials::UI::{UserConsentVerifier, UserConsentVerifierAvailability};
        UserConsentVerifier::CheckAvailabilityAsync()
            .and_then(|op| op.join())
            .map(|status| status == UserConsentVerifierAvailability::Available)
            .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[tauri::command]
fn biometric_verify(reason: String) -> bool {
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::Security::Credentials::UI::{UserConsentVerificationResult, UserConsentVerifier};
        let msg = HSTRING::from(reason);
        UserConsentVerifier::RequestVerificationAsync(&msg)
            .and_then(|op| op.join())
            .map(|res| res == UserConsentVerificationResult::Verified)
            .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        let _ = reason;
        false
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = win.hide();
        } else {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sc_new = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyN);
    let sc_clip = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyV);
    let sc_toggle = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyF);

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![biometric_available, biometric_verify])
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if shortcut == &sc_new {
                        show_main_window(app);
                        let _ = app.emit("folio://new-note", ());
                    } else if shortcut == &sc_clip {
                        let _ = app.emit("folio://clip-inbox", ());
                    } else if shortcut == &sc_toggle {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            // Register global hotkeys (ignore errors if another app already claimed one)
            let _ = app.global_shortcut().register(sc_new);
            let _ = app.global_shortcut().register(sc_clip);
            let _ = app.global_shortcut().register(sc_toggle);

            // Build Windows system tray menu
            let show_i = MenuItem::with_id(app, "show", "Show Folio (Ctrl+Alt+F)", true, None::<&str>)?;
            let new_i = MenuItem::with_id(app, "new", "New Note (Ctrl+Alt+N)", true, None::<&str>)?;
            let clip_i = MenuItem::with_id(app, "clip", "Send Clipboard to Inbox (Ctrl+Alt+V)", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Folio", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &new_i, &clip_i, &sep, &quit_i])?;

            let mut tray = TrayIconBuilder::new()
                .tooltip("Folio — Notes")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "new" => {
                        show_main_window(app);
                        let _ = app.emit("folio://new-note", ());
                    }
                    "clip" => {
                        let _ = app.emit("folio://clip-inbox", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            // Background Windows clipboard watcher: captures Ctrl+C automatically even in tray
            let clip_handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut last = clip_handle.clipboard().read_text().unwrap_or_default();
                loop {
                    std::thread::sleep(Duration::from_millis(850));
                    if let Ok(cur) = clip_handle.clipboard().read_text() {
                        let trimmed = cur.trim();
                        if !trimmed.is_empty() && trimmed.len() <= 12_000 && cur != last {
                            last = cur.clone();
                            let _ = clip_handle.emit("folio://clipboard-changed", cur);
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            // Hide to system tray when clicking the close button so hotkeys & reminders stay alive
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Folio");
}
