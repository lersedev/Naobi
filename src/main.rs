#![cfg_attr(windows, windows_subsystem = "windows")]
mod scan;
use serde_json::{Value, json};
use std::{
    process::Command,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
enum Msg {
    Request(Value),
    Result(scan::Report),
    Moved(usize),
}
fn disks() -> Value {
    let mut list = vec![];
    for d in sysinfo::Disks::new_with_refreshed_list().list() {
        let path = d.mount_point();
        #[cfg(target_os = "macos")]
        if path.to_str() != Some("/") && !path.starts_with("/Volumes") {
            continue;
        }
        if d.total_space() > 0 {
            list.push(json!({"name":d.name().to_string_lossy(),"mount":path.to_string_lossy(),"fs":d.file_system().to_string_lossy(),"free":d.available_space(),"size":d.total_space()}))
        }
    }
    list.sort_by_key(|v| v["mount"].as_str().unwrap().to_owned());
    json!(list)
}
fn utility() -> bool {
    #[cfg(target_os = "macos")]
    let result = Command::new("/usr/bin/open")
        .args(["-b", "com.apple.DiskUtility"])
        .spawn();
    #[cfg(windows)]
    let result = {
        let system = std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_default())
            .join("System32");
        Command::new(system.join("mmc.exe"))
            .arg(system.join("diskmgmt.msc"))
            .spawn()
    };
    result.is_ok()
}
fn main() {
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let window = WindowBuilder::new()
        .with_title("Luma")
        .with_inner_size(LogicalSize::new(1080., 740.))
        .with_min_inner_size(LogicalSize::new(850., 620.))
        .build(&event_loop)
        .unwrap();
    let proxy = event_loop.create_proxy();
    let ipc = proxy.clone();
    let html = include_str!("../ui/index.html")
        .replace(
            "/*STYLE*/",
            concat!(
                include_str!(concat!(env!("OUT_DIR"), "/fonts.css")),
                include_str!("../ui/style.css")
            ),
        )
        .replace("/*LANG*/", include_str!("../ui/lang.js"))
        .replace("/*APP*/", include_str!("../ui/app.js"));
    let web = wry::WebViewBuilder::new()
        .with_html(html)
        .with_navigation_handler(|u| u == "about:blank" || u.starts_with("data:text/html"))
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_ipc_handler(move |r| {
            if let Ok(v) = serde_json::from_str(r.body()) {
                let _ = ipc.send_event(Msg::Request(v));
            }
        })
        .build(&window)
        .unwrap();
    let send = move |key: &str, data: Value| {
        let _ = web.evaluate_script(&format!("receive('{key}',{data})"));
    };
    let mut report = scan::Report::default();
    let mut busy = false;
    let stop = Arc::new(AtomicBool::new(false));
    let mut root = dirs::download_dir().and_then(|d| d.canonicalize().ok());
    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *flow = ControlFlow::Exit,
            Event::UserEvent(msg) => match msg {
                Msg::Result(r) => {
                    busy = false;
                    report = r;
                    if stop.load(Ordering::Relaxed) {
                        report = Default::default()
                    }
                    send("results", json!(report))
                }
                Msg::Moved(n) => {
                    busy = false;
                    send("moved", json!(n))
                }
                Msg::Request(v) => {
                    let reply = proxy.clone();
                    match v["cmd"].as_str().unwrap_or("") {
                        "init" => send(
                            "init",
                            json!({"root":root,"disks":disks(),"mac":cfg!(target_os="macos")}),
                        ),
                        "cancel" => stop.store(true, Ordering::Relaxed),
                        _ if busy => (),
                        "utility" => {
                            if !utility() {
                                send("error", json!(null))
                            }
                        }
                        "folder" => {
                            if let Some(p) = rfd::FileDialog::new().pick_folder() {
                                let path = p.canonicalize().ok();
                                if path.as_ref().is_some_and(|x| {
                                    [
                                        dirs::download_dir(),
                                        dirs::document_dir(),
                                        dirs::desktop_dir(),
                                        dirs::picture_dir(),
                                        dirs::video_dir(),
                                        dirs::audio_dir(),
                                    ]
                                    .into_iter()
                                    .flatten()
                                    .any(|d| d.canonicalize().is_ok_and(|base| x.starts_with(base)))
                                }) {
                                    root = path;
                                    report = Default::default();
                                    send("root", json!(root))
                                } else {
                                    send("blocked", json!(null))
                                }
                            }
                        }
                        "scan" => {
                            if let Some(p) = root.clone() {
                                busy = true;
                                report = Default::default();
                                stop.store(false, Ordering::Relaxed);
                                let flag = stop.clone();
                                let dup = v["dup"] == true;
                                std::thread::spawn(move || {
                                    let _ =
                                        reply.send_event(Msg::Result(scan::scan(&p, dup, &flag)));
                                });
                            } else {
                                send("blocked", json!(null))
                            }
                        }
                        "move" => {
                            if let Ok(ids) = serde_json::from_value::<Vec<usize>>(v["ids"].clone())
                            {
                                busy = true;
                                let r = std::mem::take(&mut report);
                                std::thread::spawn(move || {
                                    let _ = reply.send_event(Msg::Moved(r.move_files(ids)));
                                });
                            }
                        }
                        _ => (),
                    }
                }
            },
            _ => (),
        }
    })
}
