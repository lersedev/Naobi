use serde::Serialize;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::SystemTime,
};
use walkdir::WalkDir;
#[derive(Serialize)]
pub struct Item {
    pub path: PathBuf,
    pub size: u64,
    pub keep: Option<PathBuf>,
    pub kind: &'static str,
    pub age: u64,
    #[serde(skip)]
    root: PathBuf,
    #[serde(skip)]
    modified: SystemTime,
    #[serde(skip)]
    hash: blake3::Hash,
}
#[derive(Default, Serialize)]
pub struct Report {
    pub items: Vec<Item>,
    pub skipped: usize,
    pub limited: bool,
    pub checked: usize,
    pub bytes: u64,
    pub folders: std::collections::BTreeMap<String, u64>,
    pub types: std::collections::BTreeMap<&'static str, u64>,
    pub protected: usize,
}

fn safe(p: &Path) -> bool {
    let Ok(m) = p.symlink_metadata() else {
        return false;
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if (p.file_name().is_some() && m.file_attributes() & 6 != 0)
            || m.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) != 0
        {
            return false;
        }
    }
    !m.is_symlink()
        && !p.file_name().is_some_and(|s| {
            let name = s.to_string_lossy().to_lowercase();
            name.starts_with('.')
                || [
                    "node_modules",
                    "target",
                    "windows",
                    "appdata",
                    "library",
                    "program files",
                    "programdata",
                    "system",
                    "applications",
                ]
                .contains(&name.as_str())
                || [
                    ".app",
                    ".bundle",
                    ".photoslibrary",
                    ".framework",
                    ".backupbundle",
                ]
                .iter()
                .any(|e| name.ends_with(e))
        })
}
fn digest(p: &Path, stop: &AtomicBool) -> Option<blake3::Hash> {
    use std::io::Read;
    let mut file = fs::File::open(p).ok()?;
    let mut buf = [0; 65536];
    let mut h = blake3::Hasher::new();
    while !stop.load(Ordering::Relaxed) {
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            return Some(h.finalize());
        }
        h.update(&buf[..n]);
    }
    None
}
fn unchanged(root: &Path, p: &Path, hash: blake3::Hash) -> bool {
    p.starts_with(root)
        && root.canonicalize().is_ok_and(|r| r == root)
        && p.ancestors().take_while(|a| a.starts_with(root)).all(safe)
        && p.is_file()
        && digest(p, &AtomicBool::new(false)) == Some(hash)
}
impl Item {
    fn valid(&self) -> bool {
        self.path
            .metadata()
            .is_ok_and(|m| m.len() == self.size && m.modified().ok() == Some(self.modified))
            && self
                .keep
                .as_ref()
                .is_none_or(|p| p != &self.path && unchanged(&self.root, p, self.hash))
            && unchanged(&self.root, &self.path, self.hash)
    }
}
impl Report {
    pub fn move_files(&self, mut ids: Vec<usize>) -> usize {
        ids.sort_unstable();
        ids.dedup();
        ids.into_iter()
            .filter_map(|i| self.items.get(i))
            .filter(|i| i.valid() && trash::delete(&i.path).is_ok())
            .count()
    }
}

fn family(ext: &str) -> &'static str {
    match ext {
        "png" | "jpg" | "webp" | "gif" | "jpeg" | "heic" | "raw" | "tif" | "svg" => "photo",
        "mp4" | "mov" | "avi" | "mkv" | "webm" | "m4v" => "video",
        "mp3" | "flac" | "wav" | "m4a" | "ogg" => "audio",
        "zip" | "rar" | "7z" | "gz" | "tar" | "iso" | "dmg" | "pkg" | "msi" | "exe" => "archive",
        "pdf" | "doc" | "docx" | "xlsx" | "txt" | "pages" | "pptx" | "csv" | "md" => "doc",
        _ => "other",
    }
}
fn kind(ext: &str, age: u64, size: u64, cache: bool) -> &'static str {
    if age >= 30
        && matches!(
            ext,
            "tmp" | "log" | "part" | "crdownload" | "cache" | "download" | "dmp"
        )
    {
        return "junk";
    }
    if cache {
        return "";
    }
    if age >= 7 && matches!(ext, "dmg" | "pkg" | "msi" | "msix" | "iso") {
        return "install";
    }
    if size >= 100_000_000 || (age >= 180 && size >= 1_000_000) {
        return "big";
    }
    ""
}
pub fn scan(
    root: &Path,
    cache: bool,
    stop: &AtomicBool,
    mut progress: impl FnMut(usize, u64, usize),
) -> Report {
    let Ok(base) = root.canonicalize() else {
        return Report {
            skipped: 1,
            ..Default::default()
        };
    };
    if base != root {
        return Report {
            skipped: 1,
            limited: true,
            ..Default::default()
        };
    }
    let root = base.as_path();
    let mut last = std::time::Instant::now();
    let mut out = Report::default();
    let mut sizes: HashMap<u64, Vec<(PathBuf, SystemTime)>> = HashMap::new();
    let mut budget = 0;
    for entry in WalkDir::new(root)
        .follow_root_links(false)
        .same_file_system(true)
        .max_depth(32)
        .into_iter()
        .filter_entry(|e| safe(e.path()))
    {
        if stop.load(Ordering::Relaxed) {
            return Report::default();
        }
        budget += 1;
        if last.elapsed().as_millis() > 180 {
            progress(out.checked, out.bytes, 0);
            last = std::time::Instant::now();
        }
        if entry
            .as_ref()
            .is_ok_and(|e| e.depth() == 32 && e.file_type().is_dir())
        {
            out.limited = true;
        }
        if budget > 150000 {
            out.limited = true;
            break;
        }
        let Ok(e) = entry else {
            out.skipped += 1;
            continue;
        };
        if !e.file_type().is_file() {
            continue;
        }
        let Ok(m) = e.metadata() else {
            out.skipped += 1;
            continue;
        };
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if m.nlink() != 1 {
                continue;
            }
        }
        let Ok(time) = m.modified() else { continue };
        let path = e.into_path();
        if path.to_str().is_none() || m.len() == 0 {
            continue;
        }
        out.checked += 1;
        out.bytes += m.len();
        let relative = path.strip_prefix(root).unwrap();
        let key = if relative.components().count() > 1 {
            relative
                .components()
                .next()
                .unwrap()
                .as_os_str()
                .to_string_lossy()
                .into_owned()
        } else {
            String::new()
        };
        *out.folders.entry(key).or_default() += m.len();
        let ext = path
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase();
        *out.types.entry(family(&ext)).or_default() += m.len();
        if cache
            && kind(
                &ext,
                time.elapsed().map_or(0, |v| v.as_secs() / 86400),
                m.len(),
                true,
            )
            .is_empty()
        {
            continue;
        }
        sizes.entry(m.len()).or_default().push((path, time))
    }
    let mut sizes: Vec<_> = sizes.into_iter().collect();
    sizes.sort_by_key(|v| std::cmp::Reverse(v.0));
    let mut processed = 0;
    progress(out.checked, out.bytes, 1);
    for (size, mut paths) in sizes {
        let duplicates = !cache && paths.len() > 1;
        let mut pending = Vec::new();
        paths.sort();
        let mut seen = HashMap::new();
        for (path, modified) in paths {
            if stop.load(Ordering::Relaxed) {
                return Report::default();
            }
            if out.items.len() >= 2000 {
                out.limited = true;
                return out;
            }
            processed += 1;
            if last.elapsed().as_millis() > 180 {
                progress(out.checked, out.bytes, processed);
                last = std::time::Instant::now();
            }
            let age = modified.elapsed().map_or(0, |v| v.as_secs() / 86400);
            let ext = path
                .extension()
                .unwrap_or_default()
                .to_string_lossy()
                .to_ascii_lowercase();
            let category = kind(&ext, age, size, cache);
            if (!duplicates && category.is_empty())
                || !path
                    .ancestors()
                    .take_while(|a| a.starts_with(root))
                    .all(safe)
            {
                continue;
            }
            let Some(hash) = digest(&path, stop) else {
                out.skipped += 1;
                continue;
            };
            let mut item = Item {
                path,
                size,
                keep: None,
                age,
                kind: category,
                modified,
                hash,
                root: base.clone(),
            };
            if duplicates {
                if let Some(&(ref original, idx)) = seen.get(&hash) {
                    item.keep = Some(PathBuf::clone(original));
                    item.kind = "dup";
                    if Option::take(&mut pending[idx]).is_some() {
                        out.protected += 1
                    }
                } else {
                    seen.insert(hash, (item.path.clone(), pending.len()));
                    pending.push(Some(item));
                    continue;
                }
            }
            out.items.push(item)
        }
        for i in pending.into_iter().flatten().filter(|i| !i.kind.is_empty()) {
            if out.items.len() >= 2000 {
                out.limited = true;
                return out;
            }
            out.items.push(i)
        }
    }
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> tempfile::TempDir {
        tempfile::Builder::new()
            .prefix("naobi")
            .tempdir_in(if cfg!(windows) {
                std::env::current_dir().unwrap()
            } else {
                std::env::temp_dir()
            })
            .unwrap()
    }
    #[test]
    fn altered_target_is_rejected() {
        let dir = fixture();
        let d = dir.path().canonicalize().unwrap();
        for n in ["a", "b", "c"] {
            fs::write(d.join(n), "same").unwrap();
        }
        let r = find(&d);
        assert_eq!(r.items.len(), 2);
        assert!(r.items.iter().all(|i| i.keep == Some(d.join("a"))));
        fs::write(d.join("b"), "edit").unwrap();
        assert!(!r.items[0].valid());
        assert!(r.items[1].valid());
        assert_eq!(r.move_files(vec![0, 0, 9999]), 0);
        assert_eq!(fs::read(d.join("b")).unwrap(), b"edit");
    }
    fn find(p: &Path) -> Report {
        scan(p, false, &AtomicBool::new(false), |_, _, _| {})
    }
    #[test]
    fn protect_original() {
        let dir = fixture();
        let d = dir.path().canonicalize().unwrap();
        for n in ["a", "b", "c", ".hidden"] {
            fs::write(d.join(n), if n == "c" { "hi" } else { "ok" }).unwrap()
        }
        let r = find(&d);
        assert_eq!(r.items.len(), 1);
        let i = &r.items[0];
        assert!(i.valid());
        fs::write(d.join("a"), "no").unwrap();
        assert!(!i.valid());
    }
    #[test]
    fn age_and_type() {
        let dir = fixture();
        let canonical = dir.path().canonicalize().unwrap();
        let d = canonical.as_path();
        for n in ["old.tmp", "old.pdf", "new.tmp"] {
            let p = d.join(n);
            fs::write(&p, "test").unwrap();
            if n.starts_with("old") {
                fs::OpenOptions::new()
                    .write(true)
                    .open(p)
                    .unwrap()
                    .set_modified(SystemTime::now() - std::time::Duration::from_secs(31 * 86400))
                    .unwrap()
            }
        }
        assert_eq!(
            scan(d, true, &AtomicBool::new(false), |_, _, _| {})
                .items
                .len(),
            1
        );
        assert!(
            scan(d, true, &AtomicBool::new(true), |_, _, _| {})
                .items
                .is_empty()
        )
    }
    #[test]
    fn inventory_and_protection() {
        let dir = fixture();
        let canonical = dir.path().canonicalize().unwrap();
        let d = canonical.as_path();
        fs::create_dir(d.join("Media")).unwrap();
        for n in ["a.tmp", "Media/b.png"] {
            fs::write(d.join(n), "same").unwrap();
            fs::OpenOptions::new()
                .write(true)
                .open(d.join(n))
                .unwrap()
                .set_modified(SystemTime::now() - std::time::Duration::from_secs(40 * 86400))
                .unwrap();
        }
        let r = find(d);
        assert_eq!(r.items.len(), 1);
        assert_eq!(r.items[0].kind, "dup");
        assert_eq!(r.protected, 1);
        assert_eq!(r.folders["Media"], 4);
        assert_eq!(r.bytes, 8);
        assert_eq!(r.types["photo"], 4);
    }
    #[test]
    fn boundaries() {
        assert_eq!(kind("tmp", 29, 2, false), "");
        assert_eq!(kind("dmg", 7, 4, false), "install");
        assert_eq!(kind("mov", 1, 100_000_000, false), "big");
        assert_eq!(kind("pdf", 180, 1_000_000, false), "big");
        assert_eq!(kind("mov", 90, 100_000_000, true), "");
    }
    #[cfg(unix)]
    #[test]
    fn skip_links() {
        let d = fixture();
        let a = d.path().join("a");
        fs::write(&a, "a").unwrap();
        std::os::unix::fs::symlink(&a, d.path().join("link")).unwrap();
        assert!(find(&d.path().canonicalize().unwrap()).items.is_empty());
        let link = d.path().join("folder-link");
        std::os::unix::fs::symlink(d.path(), &link).unwrap();
        assert!(find(&link).limited)
    }
}
