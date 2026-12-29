use crate::inventory::{Entry, Inventory};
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
    pub inventory: Inventory,
    pub fast: bool,
    pub hashed: usize,
    pub sampled: usize,
    pub elapsed_ms: u128,
    #[serde(skip)]
    originals: HashMap<PathBuf, Item>,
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
// Narrow same-size groups cheaply. This is only a negative filter.
// Every reported duplicate still requires a full BLAKE3 digest.
fn sample(p: &Path, size: u64) -> Option<blake3::Hash> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = fs::File::open(p).ok()?;
    let mut buf = [0u8; 8192];
    for (n, start) in [0, size - 4096].into_iter().enumerate() {
        f.seek(SeekFrom::Start(start)).ok()?;
        f.read_exact(&mut buf[n * 4096..(n + 1) * 4096]).ok()?;
    }
    Some(blake3::hash(&buf))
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
            && self.keep.as_ref().is_none_or(|p| p != &self.path)
            && unchanged(&self.root, &self.path, self.hash)
    }
}
#[derive(Default, Serialize)]
pub struct Outcome {
    pub moved: usize,
    pub bytes: u64,
    pub changed: Vec<PathBuf>,
    pub failed: Vec<PathBuf>,
}
impl Report {
    // Swapping roles is metadata-only. The previously retained path must
    // have its own original timestamp when it becomes selectable.
    pub fn retain(&mut self, id: usize) -> bool {
        let Some(chosen) = self.items.get(id) else {
            return false;
        };
        let Some(old) = chosen.keep.clone() else {
            return false;
        };
        let Some(mut original) = self.originals.remove(&old) else {
            return false;
        };
        let new = chosen.path.clone();
        original.keep = Some(new.clone());
        original.kind = "dup";
        let mut kept = std::mem::replace(&mut self.items[id], original);
        kept.keep = None;
        for item in &mut self.items {
            if item.keep.as_ref() == Some(&old) {
                item.keep = Some(new.clone());
            }
        }
        self.originals.insert(new, kept);
        true
    }
    pub fn move_files(&self, ids: Vec<usize>, progress: impl FnMut(usize, usize)) -> Outcome {
        self.apply(ids, |p| trash::delete(p).is_ok(), progress)
    }
    fn apply(
        &self,
        mut ids: Vec<usize>,
        mut recycle: impl FnMut(&Path) -> bool,
        mut progress: impl FnMut(usize, usize),
    ) -> Outcome {
        ids.sort_unstable();
        ids.dedup();
        let mut result = Outcome::default();
        for (idx, id) in ids.iter().enumerate() {
            let Some(i) = self.items.get(*id) else {
                continue;
            };
            progress(idx + 1, ids.len());
            let valid_keep = i.keep.as_ref().is_none_or(|p| {
                self.originals
                    .get(p)
                    .is_some_and(|orig| orig.hash == i.hash && orig.valid())
            });
            if !valid_keep || !i.valid() {
                result.changed.push(i.path.clone());
                continue;
            }
            if recycle(&i.path) {
                result.moved += 1;
                result.bytes += i.size
            } else {
                result.failed.push(i.path.clone())
            }
        }
        result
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
fn classify(
    min_mb: u64,
    old_days: u64,
    ext: &str,
    age: u64,
    size: u64,
    cache: bool,
) -> &'static str {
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
    if size >= min_mb * 1_000_000 || (age >= old_days && size >= 1_000_000) {
        return "big";
    }
    ""
}
#[derive(Clone, Debug, Serialize)]
pub struct Options {
    pub roots: Vec<PathBuf>,
    pub excluded: Vec<PathBuf>,
    pub cache: bool,
    pub fast: bool,
    pub min_mb: u64,
    pub old_days: u64,
}
impl Options {
    pub fn new(roots: Vec<PathBuf>) -> Self {
        Self {
            roots,
            excluded: vec![],
            cache: false,
            fast: false,
            min_mb: 100,
            old_days: 180,
        }
    }
}
#[cfg(test)]
fn kind(ext: &str, age: u64, size: u64, cache: bool) -> &'static str {
    classify(100, 180, ext, age, size, cache)
}
#[cfg(test)]
fn scan(
    root: &Path,
    cache: bool,
    stop: &AtomicBool,
    progress: impl FnMut(usize, u64, usize),
) -> Report {
    let mut options = Options::new(vec![root.to_owned()]);
    options.cache = cache;
    run(&options, stop, progress)
}
pub fn run(opts: &Options, stop: &AtomicBool, progress: impl FnMut(usize, u64, usize)) -> Report {
    let start = std::time::Instant::now();
    let mut r = scan_inner(opts, stop, progress);
    r.elapsed_ms = start.elapsed().as_millis();
    r
}
fn scan_inner(
    opts: &Options,
    stop: &AtomicBool,
    mut progress: impl FnMut(usize, u64, usize),
) -> Report {
    let cache = opts.cache;
    let mut last = std::time::Instant::now();
    let mut out = Report {
        fast: opts.fast,
        inventory: Inventory {
            roots: opts.roots.clone(),
            excluded: opts.excluded.clone(),
            ..Default::default()
        },
        ..Default::default()
    };
    let mut sizes: HashMap<u64, Vec<(PathBuf, SystemTime, usize)>> = HashMap::new();
    let mut budget = 0;
    for (root_id, root) in opts.roots.iter().enumerate() {
        if !root.is_dir() || !root.canonicalize().is_ok_and(|r| r == *root) || !safe(root) {
            out.skipped += 1;
            out.limited = true;
            continue;
        }
        for entry in WalkDir::new(root)
            .follow_root_links(false)
            .same_file_system(true)
            .max_depth(32)
            .into_iter()
            .filter_entry(|e| {
                !opts.excluded.iter().any(|p| e.path().starts_with(p)) && safe(e.path())
            })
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
            out.inventory.files.push(Entry {
                path: path.clone(),
                bytes: m.len(),
                family: family(&ext),
                age: time.elapsed().map_or(0, |v| v.as_secs() / 86400),
            });
            if opts.fast {
                continue;
            }
            if cache
                && classify(
                    opts.min_mb,
                    opts.old_days,
                    &ext,
                    time.elapsed().map_or(0, |v| v.as_secs() / 86400),
                    m.len(),
                    true,
                )
                .is_empty()
            {
                continue;
            }
            sizes
                .entry(m.len())
                .or_default()
                .push((path, time, root_id))
        }
    }
    if opts.fast {
        return out;
    }
    let mut sizes: Vec<_> = sizes.into_iter().collect();
    sizes.sort_by_key(|v| std::cmp::Reverse(v.0));
    let mut processed = 0;
    progress(out.checked, out.bytes, 1);
    for (size, mut paths) in sizes {
        let group = !cache && paths.len() > 1;
        let sample_group = group && size >= 1_000_000;
        let mut frequencies = HashMap::new();
        let mut samples = HashMap::new();
        if sample_group {
            for (p, _, idx) in &paths {
                if stop.load(Ordering::Relaxed) {
                    return Report::default();
                }
                if !p
                    .ancestors()
                    .take_while(|a| a.starts_with(&opts.roots[*idx]))
                    .all(safe)
                {
                    continue;
                }
                if let Some(fingerprint) = sample(p, size) {
                    out.sampled += 1;
                    *frequencies.entry(fingerprint).or_insert(0usize) += 1;
                    samples.insert(p.clone(), fingerprint);
                } else {
                    out.skipped += 1
                }
            }
        }
        let mut pending = Vec::new();
        paths.sort();
        let mut seen = HashMap::new();
        for (path, modified, root_id) in paths {
            let root = &opts.roots[root_id];
            let duplicates =
                group && (!sample_group || samples.get(&path).is_some_and(|k| frequencies[k] > 1));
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
            let category = classify(opts.min_mb, opts.old_days, &ext, age, size, cache);
            if (sample_group && !samples.contains_key(&path))
                || (!duplicates && category.is_empty())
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
            if !path
                .metadata()
                .is_ok_and(|m| m.len() == size && m.modified().ok() == Some(modified))
            {
                out.skipped += 1;
                continue;
            }
            out.hashed += 1;
            let mut item = Item {
                path,
                size,
                keep: None,
                age,
                kind: category,
                modified,
                hash,
                root: root.clone(),
            };
            if duplicates {
                if let Some(&(ref original, idx)) = seen.get(&hash) {
                    item.keep = Some(PathBuf::clone(original));
                    item.kind = "dup";
                    if let Some(first) = Option::take(&mut pending[idx]) {
                        out.originals.insert(original.clone(), first);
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
        assert_eq!(r.move_files(vec![0, 0, 9999], |_, _| {}).moved, 0);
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
        assert_eq!(
            r.apply(vec![0], |_| panic!("invalid original"), |_, _| {})
                .changed
                .len(),
            1
        );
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

    #[test]
    fn cross_folder_keep_and_failures() {
        let temp = fixture();
        let base = temp.path().canonicalize().unwrap();
        let left = base.join("left");
        let right = base.join("right");
        fs::create_dir(&left).unwrap();
        fs::create_dir(&right).unwrap();
        for p in [left.join("1"), left.join("2"), right.join("3")] {
            fs::write(p, "abc").unwrap()
        }
        let mut opts = Options::new(vec![left.clone()]);
        assert!(!crate::inventory::add_root(&mut opts.roots, base.clone()));
        assert!(!crate::inventory::add_root(
            &mut opts.roots,
            left.join("child")
        ));
        assert!(crate::inventory::add_root(&mut opts.roots, right.clone()));
        let mut r = run(&opts, &AtomicBool::new(false), |_, _, _| {});
        assert!(r.retain(1));
        let kept = right.join("3");
        assert!(
            r.items
                .iter()
                .all(|i| i.keep.as_ref() == Some(&kept) && i.path != kept)
        );
        let outcome = r.apply(vec![0, 0, 1, 99], |p| p == left.join("1"), |_, _| {});
        assert_eq!(outcome.moved, 1);
        assert_eq!(outcome.bytes, 3);
        assert_eq!(outcome.failed.len(), 1);
        fs::write(kept, "xyz").unwrap();
        assert_eq!(
            r.apply(vec![0, 1], |_| panic!("protected copy changed"), |_, _| {})
                .changed
                .len(),
            2
        )
    }
    #[test]
    fn fast_tree_and_exclusions() {
        use crate::inventory::Query;
        let t = fixture();
        let base = t.path().canonicalize().unwrap();
        let deep = base.join("a/b");
        fs::create_dir_all(&deep).unwrap();
        let excluded = base.join("private");
        fs::create_dir(&excluded).unwrap();
        fs::write(excluded.join("private.txt"), "hidden").unwrap();
        fs::write(deep.join("picture.png"), "photo").unwrap();
        for n in 0..53 {
            fs::write(deep.join(format!("note{n}.txt")), "doc").unwrap()
        }
        let mut opts = Options::new(vec![base.clone()]);
        opts.fast = true;
        opts.excluded.push(excluded);
        let r = run(&opts, &AtomicBool::new(false), |_, _, _| {});
        assert_eq!(r.checked, 54);
        assert_eq!(r.hashed, 0);
        assert!(r.items.is_empty());
        let v = r.inventory.view(Query {
            folder: Some(base.clone()),
            ..Default::default()
        });
        assert_eq!(v.folders[0].0, base.join("a"));
        assert_eq!(v.bytes, 164);
        let v = r.inventory.view(Query {
            folder: Some(deep),
            family: "doc".into(),
            search: "NOTE".into(),
            offset: 50,
        });
        assert_eq!(v.parent, Some(base.join("a")));
        assert_eq!(v.largest.len(), 3);
        assert_eq!(v.bytes, 159);
        let file = base.join("report.json");
        crate::export(&r, &file).unwrap();
        assert!(crate::export(&r, &file).is_err());
        let json: serde_json::Value = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
        assert_eq!(json["overview"]["count"], 54);
    }
    #[test]
    fn same_edges_different_middle() {
        let t = fixture();
        let base = t.path().canonicalize().unwrap();
        let mut data = vec![0; 1_000_000];
        fs::write(base.join("a"), &data).unwrap();
        data[500000] = 1;
        fs::write(base.join("b"), &data).unwrap();
        data[1] = 1;
        fs::write(base.join("c"), &data).unwrap();
        let r = find(&base);
        assert_eq!(r.sampled, 3);
        assert_eq!(r.hashed, 2);
        assert_eq!(r.items.len(), 0);
        let mut opts = Options::new(vec![base]);
        opts.min_mb = 1;
        let r = run(&opts, &AtomicBool::new(false), |_, _, _| {});
        assert_eq!(r.items.len(), 3);
        assert!(r.items.iter().all(|i| i.kind == "big"))
    }
}
