//! The synced listing of a folder, which follows the folder's changes.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures_util::stream;
use notify::event::ModifyKind;
use notify::{Event, EventKind, PathOp, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use serde_json::Value;
use tokio::sync::mpsc;
use tokio::time::sleep;

use crate::files::{Entry, Error, Root, run_blocking};
use crate::live::Updates;

/// How long to wait after a change before listing the folder again, so that
/// changes that come together are synced together.
const SETTLE_DELAY: Duration = Duration::from_millis(200);

/// How often to list a folder that can't be watched, such as one that doesn't
/// exist yet.
const RETRY_INTERVAL: Duration = Duration::from_secs(1);

/// A folder's entries, or why they can't be listed.
#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Listing {
    /// The folder's entries.
    Entries(Vec<Entry>),
    /// Why the folder can't be listed.
    Error(Error),
}

/// Returns the updates of the listing of the folder at `path` in `root`,
/// starting from its current listing.
pub fn listing_updates(root: Root, path: &str) -> Updates {
    let folder = WatchedFolder {
        root,
        path: Path::new(path).into(),
        changes: None,
        last: None,
    };
    Box::pin(stream::unfold(folder, |mut folder| async move {
        let listing = folder.next_listing().await;
        Some((listing, folder))
    }))
}

/// A folder whose listing is synced.
struct WatchedFolder {
    /// The served folder that the folder is in.
    root: Root,
    /// The folder's path, relative to the served folder.
    path: Arc<Path>,
    /// The changes since the last listing, or `None` if the folder can't be
    /// watched.
    changes: Option<Changes>,
    /// The last listing that was synced, or `None` if there's none yet.
    last: Option<Value>,
}

impl WatchedFolder {
    /// Waits until the folder's listing differs from the last one, and returns
    /// it.
    async fn next_listing(&mut self) -> Value {
        loop {
            if self.last.is_some() {
                self.wait_for_change().await;
            }
            let root = self.root.clone();
            let path = Arc::clone(&self.path);
            let (changes, listing) = run_blocking(move || {
                // Watches the folder before listing it, so that no change in
                // between is missed, and watches it anew each time, since it
                // may have been replaced by another folder.
                let changes = Changes::watch(&root, &path);
                let listing = root
                    .list(&path)
                    .map_or_else(|error| Listing::Error(error.into()), Listing::Entries);
                (changes, listing)
            })
            .await;
            self.changes = changes;
            let listing = serde_json::to_value(listing).expect("listing should serialize to JSON");
            if self.last.as_ref() != Some(&listing) {
                self.last = Some(listing.clone());
                return listing;
            }
        }
    }

    /// Waits until the folder may have changed since it was last listed.
    async fn wait_for_change(&mut self) {
        if let Some(changes) = &mut self.changes {
            changes.receiver.recv().await;
            sleep(SETTLE_DELAY).await;
        } else {
            sleep(RETRY_INTERVAL).await;
        }
    }
}

/// The changes of a watched folder.
struct Changes {
    /// Watches the folder for as long as it's held.
    _watcher: RecommendedWatcher,
    /// Receives a message once the folder has changed.
    receiver: mpsc::Receiver<()>,
}

impl Changes {
    /// Starts watching the folder at `path` in `root`, or returns `None` if it
    /// can't be watched.
    fn watch(root: &Root, path: &Path) -> Option<Self> {
        let surroundings = Surroundings::find(root, path)?;
        let folder = surroundings.folder.clone();
        let others = surroundings.others();

        let (sender, receiver) = mpsc::channel(1);
        let handler = move |event: notify::Result<Event>| {
            if event.map_or(true, |event| surroundings.are_changed_by(&event)) {
                // A full channel already tells that the folder has changed.
                sender.try_send(()).ok();
            }
        };
        let mut watcher = notify::recommended_watcher(handler).ok()?;
        watcher.watch(&folder, RecursiveMode::NonRecursive).ok()?;
        // Watched in one batch, since macOS restarts the watcher for each. The
        // folder itself can still be followed without the ones that fail.
        let mut others: Vec<_> = others
            .into_iter()
            .map(PathOp::watch_non_recursive)
            .collect();
        while let Err(error) = watcher.update_paths(others) {
            others = error.remaining;
        }
        Some(Self {
            _watcher: watcher,
            receiver,
        })
    }
}

/// A folder along with what's around it that its listing depends on, all as
/// actual paths.
struct Surroundings {
    /// The folder itself.
    folder: PathBuf,
    /// The entries of the folders above that lead to the folder, such as one
    /// that makes it missing when renamed.
    steps: Vec<PathBuf>,
    /// The folders in the folder, whose modification times change along with
    /// which entries they have.
    folders: HashSet<PathBuf>,
}

impl Surroundings {
    /// Finds the surroundings of the folder at `path` in `root`, or returns
    /// `None` if there's no such folder.
    fn find(root: &Root, path: &Path) -> Option<Self> {
        let folder = root.resolve(path).ok()?;
        // Each step is an entry of a folder that's already resolved, so a step
        // that's a symlink is followed as the symlink itself.
        let steps = path
            .ancestors()
            .filter_map(|step| Some(root.resolve(step.parent()?).ok()?.join(step.file_name()?)))
            .collect();
        let folders = fs::read_dir(&folder)
            .into_iter()
            .flatten()
            .filter_map(|entry| root.resolve(&entry.ok()?.path()).ok())
            .filter(|path| path.is_dir())
            .collect();
        Some(Self {
            folder,
            steps,
            folders,
        })
    }

    /// Returns the folders to watch other than the folder itself.
    fn others(&self) -> Vec<PathBuf> {
        let parents = self.steps.iter().filter_map(|step| step.parent());
        parents
            .map(Path::to_owned)
            .chain(self.folders.iter().cloned())
            .collect()
    }

    /// Returns whether `event`, which comes from one of the watched folders,
    /// may change the listing of the folder.
    fn are_changed_by(&self, event: &Event) -> bool {
        // Reading a folder, such as to list it, doesn't change it.
        if event.kind.is_access() {
            return false;
        }
        let changes_entries = matches!(
            event.kind,
            EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_))
        );
        let is_related = |path: &PathBuf| {
            let parent = path.parent().unwrap_or(path);
            *path == self.folder
                || parent == self.folder
                || self.steps.contains(path)
                || (changes_entries && self.folders.contains(parent))
        };
        event.need_rescan() || event.paths.iter().any(is_related)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::fs::symlink;
    use std::time::SystemTime;

    use futures_util::{FutureExt, StreamExt};
    use notify::event::CreateKind;
    use serde_json::json;
    use tempfile::{TempDir, tempdir};

    fn watch(path: &str) -> (TempDir, Updates) {
        let served = tempdir().unwrap();
        let updates = listing_updates(Root::open(served.path()).unwrap(), path);
        (served, updates)
    }

    /// Returns the names in the next listing that has as many as `count`,
    /// since a change may be synced in several steps.
    async fn next_names(updates: &mut Updates, count: usize) -> Vec<String> {
        loop {
            let listing = updates.next().await.unwrap();
            let entries = listing["entries"].as_array().unwrap();
            if entries.len() == count {
                let names = entries.iter().map(|entry| entry["name"].as_str().unwrap());
                return names.map(str::to_owned).collect();
            }
        }
    }

    #[tokio::test(start_paused = true)]
    async fn follow_changes() {
        let (served, mut updates) = watch("");
        assert_eq!(updates.next().await, Some(json!({"entries": []})));
        fs::write(served.path().join("a.txt"), "").unwrap();
        assert_eq!(next_names(&mut updates, 1).await, ["a.txt"]);
        fs::write(served.path().join("b.txt"), "").unwrap();
        assert_eq!(next_names(&mut updates, 2).await, ["a.txt", "b.txt"]);
        fs::remove_file(served.path().join("a.txt")).unwrap();
        assert_eq!(next_names(&mut updates, 1).await, ["b.txt"]);
    }

    #[tokio::test(start_paused = true)]
    async fn follow_folder_being_created_and_removed() {
        let (served, mut updates) = watch("a");
        let missing = json!({"error": "missing"});
        assert_eq!(updates.next().await.as_ref(), Some(&missing));
        fs::create_dir(served.path().join("a")).unwrap();
        assert_eq!(updates.next().await, Some(json!({"entries": []})));
        fs::remove_dir(served.path().join("a")).unwrap();
        assert_eq!(updates.next().await.as_ref(), Some(&missing));
    }

    #[tokio::test(start_paused = true)]
    async fn follow_folders_above_being_moved() {
        let (served, mut updates) = watch("a/b/c");
        fs::create_dir_all(served.path().join("a/b/c")).unwrap();
        assert_eq!(updates.next().await, Some(json!({"entries": []})));
        fs::rename(served.path().join("a"), served.path().join("moved")).unwrap();
        assert_eq!(updates.next().await, Some(json!({"error": "missing"})));
    }

    #[tokio::test(start_paused = true)]
    async fn follow_symlink_above_being_replaced() {
        let (served, mut updates) = watch("link/a");
        for target in ["old", "new"] {
            fs::create_dir_all(served.path().join(target).join("a")).unwrap();
            fs::write(served.path().join(target).join("a").join(target), "").unwrap();
        }
        symlink("old", served.path().join("link")).unwrap();
        assert_eq!(next_names(&mut updates, 1).await, ["old"]);
        symlink("new", served.path().join("link.tmp")).unwrap();
        fs::rename(served.path().join("link.tmp"), served.path().join("link")).unwrap();
        assert_eq!(next_names(&mut updates, 1).await, ["new"]);
    }

    #[tokio::test(start_paused = true)]
    async fn follow_modification_times_of_folders() {
        let (served, mut updates) = watch("");
        for name in ["a", "locked"] {
            let path = served.path().join(name);
            fs::create_dir(&path).unwrap();
            let folder = fs::File::open(&path).unwrap();
            folder.set_modified(SystemTime::UNIX_EPOCH).unwrap();
        }
        let locked = fs::Permissions::from_mode(0o000);
        fs::set_permissions(served.path().join("locked"), locked).unwrap();
        let listing = updates.next().await.unwrap();
        assert_eq!(listing["entries"][0]["modified"], 0);
        fs::write(served.path().join("a/b.txt"), "").unwrap();
        let listing = updates.next().await.unwrap();
        assert_ne!(listing["entries"][0]["modified"], 0);
        assert_eq!(listing["entries"][1]["modified"], 0);
    }

    #[test]
    fn ignore_unrelated_changes() {
        let (served, _) = watch("");
        fs::create_dir_all(served.path().join("a/b/c")).unwrap();
        let root = Root::open(served.path()).unwrap();
        let surroundings = Surroundings::find(&root, Path::new("a/b")).unwrap();
        let created = EventKind::Create(CreateKind::Any);
        let written = EventKind::Modify(ModifyKind::Any);
        for (kind, path, expected) in [
            (written, "a/b", true),
            (written, "a/b/d.txt", true),
            (created, "a/b/c/d.txt", true),
            (written, "a/b/c/d.txt", false),
            (written, "a", true),
            (created, "a/d.txt", false),
            (created, "d.txt", false),
        ] {
            let path = root.resolve(Path::new("")).unwrap().join(path);
            let event = Event::new(kind).add_path(path.clone());
            assert_eq!(surroundings.are_changed_by(&event), expected, "{path:?}");
        }
    }

    #[tokio::test]
    async fn stay_quiet_without_changes() {
        let (served, mut updates) = watch("");
        fs::write(served.path().join("a.txt"), "").unwrap();
        assert_eq!(next_names(&mut updates, 1).await, ["a.txt"]);
        fs::read_dir(served.path()).unwrap();
        fs::read(served.path().join("a.txt")).unwrap();
        sleep(SETTLE_DELAY * 2).await;
        assert_eq!(updates.next().now_or_never(), None);
    }
}
