//! The synced listing of a folder, which follows the folder's changes.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures_util::stream;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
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
    /// Starts watching the folder at `path` in `root`, without the folders in
    /// it, or returns `None` if it can't be watched.
    ///
    /// The folders above it are watched too, but only for changes of the
    /// entries that lead to it, such as one being renamed.
    fn watch(root: &Root, path: &Path) -> Option<Self> {
        let folder = root.resolve(path).ok()?;
        // Each step is an entry of a folder that's already resolved, so a step
        // that's a symlink is followed as the symlink itself.
        let steps: Vec<PathBuf> = path
            .ancestors()
            .filter_map(|step| Some(root.resolve(step.parent()?).ok()?.join(step.file_name()?)))
            .collect();
        let parents: Vec<PathBuf> = steps
            .iter()
            .filter_map(|step| step.parent().map(Path::to_owned))
            .collect();

        let (sender, receiver) = mpsc::channel(1);
        let listed = folder.clone();
        let handler = move |event: notify::Result<Event>| {
            let is_change = event.map_or(true, |event| {
                // Reading a folder, such as to list it, doesn't change it.
                !event.kind.is_access()
                    && (event.need_rescan()
                        || event
                            .paths
                            .iter()
                            .any(|path| path.starts_with(&listed) || steps.contains(path)))
            });
            if is_change {
                // A full channel already tells that the folder has changed.
                sender.try_send(()).ok();
            }
        };
        let mut watcher = notify::recommended_watcher(handler).ok()?;
        watcher.watch(&folder, RecursiveMode::NonRecursive).ok()?;
        for parent in parents {
            // The folder itself can still be followed without it.
            watcher.watch(&parent, RecursiveMode::NonRecursive).ok();
        }
        Some(Self {
            _watcher: watcher,
            receiver,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;

    use futures_util::{FutureExt, StreamExt};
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
