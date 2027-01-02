//! The app's calls and synced objects.

use serde_json::Value;

use crate::files::Root;
use crate::folder::listing_updates;
use crate::live::{Error, Service, Updates};
use crate::watcher::Watcher;

/// The app's service, which has no calls yet.
///
/// Each folder's listing is synced as `folder:{path}`, with the path relative
/// to the served folder and empty for the served folder itself.
pub struct App {
    /// The served folder.
    root: Root,
    /// Watches the folders whose listings are synced.
    watcher: Watcher,
}

impl App {
    /// Creates the service of an app that serves `root`.
    pub fn new(root: Root) -> Self {
        Self {
            root,
            watcher: Watcher::default(),
        }
    }
}

impl Service for App {
    fn call(
        &self,
        method: &str,
        _params: &Value,
    ) -> impl Future<Output = Result<Value, Error>> + Send {
        std::future::ready(Err(Error::new(
            "unknown_method",
            format!("no method named {method}"),
        )))
    }

    fn subscribe(&self, key: &str) -> Option<Updates> {
        key.strip_prefix("folder:")
            .map(|path| listing_updates(self.watcher.clone(), self.root.clone(), path))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    use futures_util::StreamExt;

    fn app() -> App {
        let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/web/public");
        App::new(Root::open(Path::new(folder)).unwrap())
    }

    #[tokio::test]
    async fn reject_unknown_method() {
        let result = app().call("nope", &Value::Null).await;
        let error = Error::new("unknown_method", "no method named nope");
        assert_eq!(result, Err(error));
    }

    #[tokio::test]
    async fn sync_folder_listing() {
        let listing = app().subscribe("folder:").unwrap().next().await.unwrap();
        assert_eq!(listing["entries"][0]["name"], "react.svg");
    }

    #[test]
    fn have_no_other_synced_objects() {
        assert!(app().subscribe("nope").is_none());
    }
}
