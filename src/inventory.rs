// Store paths only in the Rust process. A view is one level of the tree plus
// the heaviest files below it, never the entire scan over IPC.
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

#[derive(Debug, Default, Serialize)]
pub struct Inventory {
    pub roots: Vec<PathBuf>,
    pub excluded: Vec<PathBuf>,
    #[serde(skip)]
    pub files: Vec<Entry>,
}
#[derive(Debug, Serialize)]
pub struct Entry {
    pub path: PathBuf,
    pub bytes: u64,
    pub family: &'static str,
    pub age: u64,
}
#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Query {
    pub folder: Option<PathBuf>,
    pub family: String,
    pub search: String,
    pub offset: usize,
}
#[derive(Serialize, Default)]
pub struct View<'a> {
    pub folder: Option<PathBuf>,
    pub parent: Option<PathBuf>,
    pub folders: Vec<(PathBuf, u64, usize)>,
    pub types: BTreeMap<&'static str, u64>,
    pub bytes: u64,
    pub count: usize,
    pub offset: usize,
    pub largest: Vec<(usize, &'a Entry)>,
}
impl Inventory {
    pub fn view(&self, q: Query) -> View<'_> {
        let folder = q
            .folder
            .filter(|p| self.roots.iter().any(|r| p.starts_with(r)));
        let parent = folder
            .as_ref()
            .and_then(|p| p.parent())
            .filter(|p| self.roots.iter().any(|r| p.starts_with(r)))
            .map(Path::to_path_buf);
        let mut view = View {
            folder,
            parent,
            ..Default::default()
        };
        let mut groups = BTreeMap::<PathBuf, (u64, usize)>::new();
        let search = q.search.to_lowercase();
        let mut files = Vec::new();
        for (idx, e) in self.files.iter().enumerate() {
            if let Some(p) = &view.folder
                && !e.path.starts_with(p)
            {
                continue;
            }
            if !search.is_empty() && !e.path.to_string_lossy().to_lowercase().contains(&search) {
                continue;
            }
            *view.types.entry(e.family).or_default() += e.bytes;
            if !q.family.is_empty() && q.family != e.family {
                continue;
            }
            let child = if let Some(p) = &view.folder {
                e.path
                    .parent()
                    .and_then(|d| d.strip_prefix(p).ok())
                    .and_then(|p| p.iter().next())
                    .map(|n| p.join(n))
            } else {
                self.roots.iter().find(|r| e.path.starts_with(r)).cloned()
            };
            if let Some(path) = child {
                let pair = groups.entry(path).or_default();
                pair.0 += e.bytes;
                pair.1 += 1;
            }
            view.bytes += e.bytes;
            files.push((idx, e));
        }
        view.folders = groups.into_iter().map(|(p, (n, c))| (p, n, c)).collect();
        view.folders.sort_by_key(|g| std::cmp::Reverse(g.1));
        view.count = files.len();
        view.offset = q.offset.min(view.count.saturating_sub(1) / 50 * 50);
        files.sort_unstable_by_key(|(id, e)| (std::cmp::Reverse(e.bytes), *id));
        view.largest = files.into_iter().skip(view.offset).take(50).collect();
        view
    }
}
pub fn add_root(roots: &mut Vec<PathBuf>, p: PathBuf) -> bool {
    if roots.iter().any(|r| p.starts_with(r) || r.starts_with(&p)) {
        return false;
    }
    roots.push(p);
    true
}
