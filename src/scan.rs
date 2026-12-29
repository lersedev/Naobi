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
fn unchanged(p: &Path, hash: blake3::Hash) -> bool {
    p.ancestors().filter(|a| a.file_name().is_some()).all(safe)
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
                .is_none_or(|p| p != &self.path && unchanged(p, self.hash))
            && unchanged(&self.path, self.hash)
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
pub fn scan(root: &Path, duplicates: bool, stop: &AtomicBool) -> Report {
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
        if !duplicates
            && (time.elapsed().map_or(true, |t| t.as_secs() < 30 * 86400)
                || !matches!(
                    path.extension().and_then(|x| x.to_str()),
                    Some("tmp" | "log" | "part" | "crdownload" | "cache")
                ))
        {
            continue;
        }
        sizes.entry(m.len()).or_default().push((path, time))
    }
    let mut sizes: Vec<_> = sizes.into_iter().collect();
    sizes.sort_by_key(|v| std::cmp::Reverse(v.0));
    for (size, mut paths) in sizes {
        if duplicates && paths.len() < 2 {
            continue;
        }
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
            let Some(hash) = digest(&path, stop) else {
                out.skipped += 1;
                continue;
            };
            let keep = if duplicates {
                if let Some(first) = seen.get(&hash) {
                    Some(PathBuf::clone(first))
                } else {
                    seen.insert(hash, path);
                    continue;
                }
            } else {
                None
            };
            out.items.push(Item {
                path,
                size,
                keep,
                modified,
                hash,
            });
        }
    }
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> tempfile::TempDir {
        tempfile::Builder::new()
            .prefix("luma")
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
        scan(p, true, &AtomicBool::new(false))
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
        let d = dir.path();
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
        assert_eq!(scan(d, false, &AtomicBool::new(false)).items.len(), 1);
        assert!(scan(d, true, &AtomicBool::new(true)).items.is_empty())
    }
    #[cfg(unix)]
    #[test]
    fn skip_links() {
        let d = fixture();
        let a = d.path().join("a");
        fs::write(&a, "a").unwrap();
        std::os::unix::fs::symlink(&a, d.path().join("link")).unwrap();
        assert!(find(d.path()).items.is_empty())
    }
}
