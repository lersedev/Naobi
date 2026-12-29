#![cfg_attr(windows, windows_subsystem = "windows")]
mod inventory;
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
    Result(Box<scan::Report>),
    Moved(scan::Outcome),
    Moving(usize, usize),
    Progress(usize, u64, usize),
    Stats(Value),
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

fn settings() -> Option<std::path::PathBuf> {
    Some(
        dirs::config_dir()?
            .join("app.naobi.cleaner")
            .join("preferences.json"),
    )
}
fn reveal(p: &std::path::Path) -> bool {
    #[cfg(target_os = "macos")]
    let r = Command::new("/usr/bin/open").arg("-R").arg(p).spawn();
    #[cfg(windows)]
    let r = Command::new(
        std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_default())
            .join("explorer.exe"),
    )
    .arg(p.parent().unwrap_or(p))
    .spawn();
    r.is_ok()
}
fn personal(path: &std::path::Path) -> bool {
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
    .any(|d| {
        d.canonicalize()
            .is_ok_and(|base| base.parent().is_some() && path.starts_with(base))
    })
}
fn export(report: &scan::Report, path: &std::path::Path) -> std::io::Result<()> {
    use std::io::Write;
    let mut stream = std::io::BufWriter::new(
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)?,
    );
    let overview = report.inventory.view(Default::default());
    serde_json::to_writer_pretty(
        &mut stream,
        &json!({"version":env!("CARGO_PKG_VERSION"),"overview":overview,"scan":report}),
    )?;
    stream.flush()
}
fn main() {
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let window = WindowBuilder::new()
        .with_title("Naobi")
        .with_inner_size(LogicalSize::new(1160., 790.))
        .with_min_inner_size(LogicalSize::new(940., 680.))
        .build(&event_loop)
        .unwrap();
    let proxy = event_loop.create_proxy();
    let ipc = proxy.clone();
    let html = include_str!("../ui/index.html")
        .replace("/*LOGO*/", env!("NAOBI_LOGO"))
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
    let downloads = dirs::download_dir().and_then(|d| d.canonicalize().ok());
    let mut options = scan::Options::new(downloads.clone().into_iter().collect());
    let mut readonly = options.roots.iter().any(|r| !personal(r));
    let stats = proxy.clone();
    std::thread::spawn(move || {
        let mut sys = sysinfo::System::new();
        loop {
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            if stats.send_event(Msg::Stats(json!({"cpu":sys.global_cpu_usage(),"ram":sys.used_memory(),"total":sys.total_memory()}))).is_err(){break}
            std::thread::sleep(std::time::Duration::from_secs(3))
        }
    });
    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *flow = ControlFlow::Exit,
            Event::UserEvent(msg) => match msg {
                Msg::Stats(data)=>send("stats",data),
                Msg::Progress(n,size,step)=>send("progress",json!([n,size,step])),
                Msg::Result(r) => {
                    busy = false;
                    if stop.load(Ordering::Relaxed) {
                        send("cancelled", Value::Null)
                    } else {
                        report = *r;
                        send("results", json!(report))
                    }
                }
                Msg::Moving(n,total)=>send("moving",json!([n,total])),
                Msg::Moved(n) => {
                    busy = false;
                    send("moved", json!(n))
                }
                Msg::Request(v) => {
                    let reply = proxy.clone();
                    match v["cmd"].as_str().unwrap_or("") {
                        "init" => send(
                            "init",
                            json!({"downloads":downloads,"root":options.roots.first(),"options":options,"readonly":readonly,"disks":disks(),"mac":cfg!(target_os="macos"),"prefs":settings().and_then(|p|std::fs::read(p).ok()).and_then(|b|serde_json::from_slice::<Value>(&b).ok())}),
                        ),
                        "cancel" => stop.store(true, Ordering::Relaxed),
                        _ if busy => (),
                        "utility" => {
                            if !utility() {
                                send("error", json!(null))
                            }
                        }
                        "prefs"=>{
                            if let Some(p)=settings()
                                && let Ok(bytes)=serde_json::to_vec(&json!({"lang":v["lang"],"light":v["light"]})){
                                    let _=std::fs::create_dir_all(p.parent().unwrap()).and_then(|_|std::fs::write(p,bytes));
                                }
                        }
                        "reveal"=>if let Some(i)=v["id"].as_u64().and_then(|n|report.items.get(n as usize))
                            && !reveal(&i.path){send("error",Value::Null)}
                        "retain"=>if let Some(id)=v["id"].as_u64()
                            && report.retain(id as usize){send("retained",json!(report.items))}
                        "browse"=>{
                            if let Ok(q)=serde_json::from_value::<inventory::Query>(v["query"].clone()){
                                send("view",json!(report.inventory.view(q)))
                            }
                        }
                        "locate"=>if let Some(e)=v["id"].as_u64().and_then(|n|report.inventory.files.get(n as usize))
                            && !reveal(&e.path){send("error",Value::Null)}
                        "export"=>{
                            if let Some(p)=rfd::FileDialog::new().add_filter("JSON",&["json"]).set_file_name("Naobi-report.json").save_file(){
                                if p.extension().is_some_and(|x|x=="json")&&export(&report,&p).is_ok(){send("saved",json!(p))}
                                else{send("saveError",Value::Null)}
                            }
                        }
                        "source"=>{
                            let action=v["which"].as_str().unwrap_or("");
                            let mut next=options.clone();
                            let id=v["id"].as_u64().unwrap_or(u64::MAX) as usize;
                            let accepted=match action{
                                "remove" if next.roots.len()>1&&id<next.roots.len()=>{next.roots.remove(id);true}
                                "include" if id<next.excluded.len()=>{next.excluded.remove(id);true}
                                _=>{
                                    let choice=match action{
                                        "cache"=>{
                                            #[cfg(windows)]let d=dirs::data_local_dir().map(|p|p.join("Temp"));
                                            #[cfg(target_os="macos")]let d=dirs::cache_dir();
                                            d
                                        }
                                        "downloads"=>downloads.clone(),
                                        "folder"|"add"|"exclude"=>rfd::FileDialog::new().pick_folder(),
                                        _=>None
                                    };
                                    let Some(choice)=choice else{if matches!(action,"downloads"|"cache"){send("error",Value::Null)} return};
                                    if action=="cache" && !choice.symlink_metadata().is_ok_and(|m|!m.is_symlink()){send("error",Value::Null);return}
                                    let Ok(path)=choice.canonicalize() else{send("error",Value::Null);return};
                                    match action{
                                        "add"=>!next.cache&&next.roots.len()<12&&inventory::add_root(&mut next.roots,path),
                                        "exclude"=>next.roots.iter().any(|p|*p!=path&&path.starts_with(p))&&inventory::add_root(&mut next.excluded,path),
                                        _=>{
                                            next.roots=vec![path];next.cache=action=="cache";next.excluded.clear();true
                                        }
                                    }
                                }
                            };
                            if accepted{
                                next.excluded.retain(|p|next.roots.iter().any(|r|p.starts_with(r)));
                                options=next;
                                readonly=!options.cache&&options.roots.iter().any(|r|!personal(r));
                                report=Default::default();
                                send("root",json!({"options":options,"readonly":readonly}))
                            }else{send("overlap",Value::Null)}
                        }
                        "scan"=>{
                            if options.roots.is_empty(){send("blocked",Value::Null);return}
                            busy=true;
                            options.fast=v["fast"]==true;
                            options.min_mb=v["mb"].as_u64().unwrap_or(100).clamp(1,100000);
                            options.old_days=v["days"].as_u64().unwrap_or(180).clamp(30,3650);
                            let opts=options.clone();
                            stop.store(false,Ordering::Relaxed);
                            let flag=stop.clone();
                            std::thread::spawn(move||{
                                let result=scan::run(&opts,&flag,|n,size,step|{let _=reply.send_event(Msg::Progress(n,size,step));});
                                let _=reply.send_event(Msg::Result(Box::new(result)));
                            });
                        }
                        "move" if !readonly => {
                            if let Ok(ids) = serde_json::from_value::<Vec<usize>>(v["ids"].clone())
                            {
                                busy = true;
                                let r = std::mem::take(&mut report);
                                std::thread::spawn(move || {
                                    let result=r.move_files(ids,|a,b|{let _=reply.send_event(Msg::Moving(a,b));});
                                    let _ = reply.send_event(Msg::Moved(result));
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn export_does_not_replace_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("report.json");
        std::fs::write(&path, b"previous").unwrap();
        assert!(export(&scan::Report::default(), &path).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"previous");
    }
}
