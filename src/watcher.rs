//! The file watcher that everything following the file system shares, since
//! the system allows each user only so many of them.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use notify::event::Flag;
use notify::{Event, EventKind, PathOp, RecommendedWatcher, RecursiveMode, Watcher as _};

/// Handles an event of any watched folder.
type Listener = Box<dyn Fn(&Event) + Send>;

/// A file watcher shared by its clones, which starts once a folder is watched.
#[derive(Clone, Default)]
pub struct Watcher(Arc<Shared>);

/// What the clones of a [`Watcher`] share.
///
/// The listeners are locked separately, since changing what's watched waits for
/// the thread that calls them.
#[derive(Default)]
struct Shared {
    /// The listeners, by the ID of their subscription.
    listeners: Arc<Mutex<HashMap<u64, Listener>>>,
    /// What's being watched.
    watches: Mutex<Watches>,
}

/// What a [`Watcher`] is watching.
#[derive(Default)]
struct Watches {
    /// The system's watcher, or `None` if it hasn't started.
    system: Option<RecommendedWatcher>,
    /// How many subscriptions need each watched folder.
    users: HashMap<PathBuf, usize>,
    /// The ID of the next subscription.
    next_id: u64,
}

impl Watcher {
    /// Watches `folder` and as many of the `others` as possible, without the
    /// folders in them, or returns `None` if `folder` can't be watched.
    ///
    /// The listener also gets the events of folders that only other
    /// subscriptions need. It may miss changes of a folder that has been
    /// replaced by another one until that's watched again.
    pub fn watch(
        &self,
        folder: &Path,
        others: HashSet<PathBuf>,
        listener: impl Fn(&Event) + Send + 'static,
    ) -> Option<Subscription> {
        let mut watches = lock(&self.0.watches);
        let id = watches.next_id;
        watches.next_id += 1;
        lock(&self.0.listeners).insert(id, Box::new(listener));

        let mut folders = others;
        folders.insert(folder.to_owned());
        for folder in &folders {
            *watches.users.entry(folder.clone()).or_default() += 1;
        }
        // Undoes the above when dropped, which has to wait for the lock.
        let subscription = Subscription {
            watcher: self.clone(),
            id,
            folders,
        };
        let is_watched = watches.start(folder, &subscription.folders, &self.0.listeners);
        drop(watches);
        is_watched.then_some(subscription)
    }
}

impl Watches {
    /// Makes the system's watcher watch `folder` and as many of `folders` as
    /// possible, returning whether `folder` is watched.
    ///
    /// The ones already watched are watched again, which has no effect unless
    /// they have been replaced by other folders.
    fn start(
        &mut self,
        folder: &Path,
        folders: &HashSet<PathBuf>,
        listeners: &Arc<Mutex<HashMap<u64, Listener>>>,
    ) -> bool {
        if self.system.is_none() {
            let listeners = Arc::clone(listeners);
            let handler = move |event| call_listeners(&listeners, event);
            self.system = notify::recommended_watcher(handler).ok();
        }
        let is_watched = self
            .system
            .as_mut()
            .is_some_and(|system| system.watch(folder, RecursiveMode::NonRecursive).is_ok());
        let others = folders.iter().filter(|other| *other != folder);
        self.update(others.map(PathOp::watch_non_recursive).collect());
        is_watched
    }

    /// Stops watching the ones of `folders` that no other subscription needs.
    fn stop(&mut self, folders: &HashSet<PathBuf>) {
        let mut unused = Vec::new();
        for folder in folders {
            if let Some(users) = self.users.get_mut(folder) {
                *users -= 1;
                if *users == 0 {
                    self.users.remove(folder);
                    unused.push(PathOp::unwatch(folder));
                }
            }
        }
        self.update(unused);
    }

    /// Applies `operations` in one batch, since macOS restarts the watcher for
    /// each, skipping the ones that fail.
    fn update(&mut self, mut operations: Vec<PathOp>) {
        if let Some(system) = &mut self.system {
            while let Err(error) = system.update_paths(operations) {
                operations = error.remaining;
            }
        }
    }
}

/// Keeps folders watched, and their events handled, until it's dropped.
pub struct Subscription {
    /// The watcher that watches the folders.
    watcher: Watcher,
    /// The ID of the subscription's listener.
    id: u64,
    /// The watched folders.
    folders: HashSet<PathBuf>,
}

impl Drop for Subscription {
    fn drop(&mut self) {
        lock(&self.watcher.0.listeners).remove(&self.id);
        lock(&self.watcher.0.watches).stop(&self.folders);
    }
}

/// Calls all `listeners` with `event`, or with one that asks to check everything
/// again if it's an error, since any change may have been missed then.
fn call_listeners(listeners: &Mutex<HashMap<u64, Listener>>, event: notify::Result<Event>) {
    let event = event.unwrap_or_else(|_| Event::new(EventKind::Other).set_flag(Flag::Rescan));
    for listener in lock(listeners).values() {
        listener(&event);
    }
}

/// Locks `mutex`, even if a thread has panicked while holding it.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::{Receiver, channel};
    use std::time::Duration;

    use tempfile::tempdir;

    /// Watches `folder`, returning the paths of the entries created anywhere.
    fn watch(watcher: &Watcher, folder: &Path) -> (Option<Subscription>, Receiver<PathBuf>) {
        let (sender, receiver) = channel();
        let subscription = watcher.watch(folder, HashSet::new(), move |event| {
            if event.kind.is_create() {
                sender.send(event.paths[0].clone()).ok();
            }
        });
        (subscription, receiver)
    }

    fn next(created: &Receiver<PathBuf>) -> PathBuf {
        created.recv_timeout(Duration::from_secs(5)).unwrap()
    }

    #[test]
    fn keep_watching_until_no_subscription_is_left() {
        let folder = tempdir().unwrap();
        let path = folder.path().canonicalize().unwrap();
        let watcher = Watcher::default();
        let (first, _) = watch(&watcher, &path);
        let (second, created) = watch(&watcher, &path);
        drop(first);
        fs::write(path.join("a"), "").unwrap();
        assert_eq!(next(&created), path.join("a"));
        drop(second);
        assert!(lock(&watcher.0.watches).users.is_empty());
        assert!(lock(&watcher.0.listeners).is_empty());
        let system = lock(&watcher.0.watches).system.take().unwrap();
        assert_eq!(system.watched_paths().unwrap(), Vec::new());
    }

    #[test]
    fn watch_folder_that_replaced_a_watched_one() {
        let folder = tempdir().unwrap();
        let path = folder.path().canonicalize().unwrap().join("a");
        let watcher = Watcher::default();
        fs::create_dir(&path).unwrap();
        let (_first, _) = watch(&watcher, &path);
        fs::rename(&path, path.with_file_name("old")).unwrap();
        fs::create_dir(&path).unwrap();
        let (_second, created) = watch(&watcher, &path);
        fs::write(path.join("b"), "").unwrap();
        assert_eq!(next(&created), path.join("b"));
    }

    #[test]
    fn ask_to_check_everything_after_an_error() {
        let (sender, receiver) = channel();
        let listener: Listener = Box::new(move |event| sender.send(event.need_rescan()).unwrap());
        let listeners = Mutex::new(HashMap::from([(0, listener)]));
        call_listeners(&listeners, Err(notify::Error::generic("failed")));
        assert!(receiver.recv().unwrap());
    }

    #[test]
    fn forget_folder_that_cannot_be_watched() {
        let folder = tempdir().unwrap();
        let watcher = Watcher::default();
        let (subscription, _) = watch(&watcher, &folder.path().join("nope"));
        assert!(subscription.is_none());
        assert!(lock(&watcher.0.watches).users.is_empty());
    }
}
