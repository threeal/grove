//! The served folder, and the read-only HTTP route that serves the files
//! inside it.

use std::fs::{self, DirEntry, Metadata};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::UNIX_EPOCH;

use axum::Router;
use axum::extract::{Path as UrlPath, Request, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde::Serialize;
use tower_http::services::ServeFile;

/// Creates the router that serves the files in `root` at `/files/{path}`.
pub fn router(root: Root) -> Router {
    Router::new()
        .route("/files/{*path}", get(serve_file))
        .with_state(root)
}

/// Responds with the contents of the file at `path`.
async fn serve_file(
    State(root): State<Root>,
    UrlPath(path): UrlPath<String>,
    request: Request,
) -> Result<Response, Error> {
    let file = run_blocking(move || root.file(Path::new(&path))).await?;
    let response = ServeFile::new(file).try_call(request).await?;
    let headers = [
        // Files such as HTML and SVG can run scripts when opened directly,
        // which must not act as the app itself. They keep their origin, which is
        // harmless without scripts, so that they can load the files next to
        // them, such as a page's styles.
        (header::CONTENT_SECURITY_POLICY, "sandbox allow-same-origin"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        // Files can change at any time, so a cached one must be checked first.
        (header::CACHE_CONTROL, "no-cache"),
    ];
    Ok((headers, response).into_response())
}

/// Runs `operation`, which blocks on the file system, without blocking other
/// requests.
pub async fn run_blocking<T: Send + 'static>(operation: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(operation)
        .await
        .expect("file system operation should not panic")
}

/// The served folder, which nothing outside of can be reached through.
#[derive(Clone)]
pub struct Root(Arc<Path>);

impl Root {
    /// Opens `folder` as the served folder, failing if it isn't a folder.
    pub fn open(folder: &Path) -> io::Result<Self> {
        let path = folder.canonicalize()?;
        if path.is_dir() {
            Ok(Self(path.into()))
        } else {
            Err(ErrorKind::NotADirectory.into())
        }
    }

    /// Resolves `path`, relative to the served folder, to the actual path it
    /// leads to.
    ///
    /// A path that leads outside the served folder, such as through `..` or a
    /// symlink, is treated as not found.
    pub fn resolve(&self, path: &Path) -> io::Result<PathBuf> {
        let path = self.0.join(path).canonicalize()?;
        if path.starts_with(&self.0) {
            Ok(path)
        } else {
            Err(ErrorKind::NotFound.into())
        }
    }

    /// Resolves `path` like [`Root::resolve`], treating anything other than a
    /// regular file as not found, since opening one such as a named pipe may
    /// block forever.
    fn file(&self, path: &Path) -> io::Result<PathBuf> {
        let path = self.resolve(path)?;
        if path.is_file() {
            Ok(path)
        } else {
            Err(ErrorKind::NotFound.into())
        }
    }

    /// Lists the entries of the folder at `path`, including hidden ones,
    /// sorted by name.
    pub fn list(&self, path: &Path) -> io::Result<Vec<Entry>> {
        let mut entries = fs::read_dir(self.resolve(path)?)?
            .map(|entry| entry.map(|entry| self.describe(&entry)))
            .collect::<io::Result<Vec<_>>>()?;
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(entries)
    }

    /// Describes `entry` by what it leads to if it's a symlink.
    fn describe(&self, entry: &DirEntry) -> Entry {
        let metadata = self.resolve(&entry.path()).and_then(fs::metadata).ok();
        let (kind, size) = match &metadata {
            Some(metadata) if metadata.is_dir() => (Kind::Folder, None),
            Some(metadata) if metadata.is_file() => (Kind::File, Some(metadata.len())),
            _ => (Kind::Other, None),
        };
        Entry {
            name: entry.file_name().to_string_lossy().into_owned(),
            kind,
            size,
            modified: metadata.as_ref().and_then(modified_millis),
        }
    }
}

/// Returns when the file was last modified, in milliseconds since the Unix
/// epoch, or `None` if that's unknown or before the epoch.
fn modified_millis(metadata: &Metadata) -> Option<u64> {
    let modified = metadata.modified().ok()?;
    let elapsed = modified.duration_since(UNIX_EPOCH).ok()?;
    u64::try_from(elapsed.as_millis()).ok()
}

/// An entry in a folder's listing.
#[derive(Serialize)]
pub struct Entry {
    /// The file name, with any invalid UTF-8 replaced.
    name: String,
    /// What the entry is.
    kind: Kind,
    /// The size in bytes, only for a file.
    size: Option<u64>,
    /// When it was last modified, in milliseconds since the Unix epoch, if
    /// known.
    modified: Option<u64>,
}

/// What an entry in a folder's listing is.
#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    /// A folder that can be listed.
    Folder,
    /// A file that can be served.
    File,
    /// Anything that can't be opened, such as a socket, or a symlink that's
    /// broken or leads outside the served folder.
    Other,
}

/// Why a file or folder can't be opened.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Error {
    /// There's no such file or folder inside the served folder.
    Missing,
    /// The server isn't permitted to read it.
    Forbidden,
    /// Reading it failed for another reason.
    Failed,
}

impl From<io::Error> for Error {
    fn from(error: io::Error) -> Self {
        match error.kind() {
            ErrorKind::NotFound
            | ErrorKind::NotADirectory
            | ErrorKind::InvalidInput
            | ErrorKind::InvalidFilename => Self::Missing,
            ErrorKind::PermissionDenied => Self::Forbidden,
            _ => Self::Failed,
        }
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let status = match self {
            Self::Missing => StatusCode::NOT_FOUND,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::Failed => StatusCode::INTERNAL_SERVER_ERROR,
        };
        status.into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::os::unix::fs::symlink;
    use std::os::unix::net::UnixListener;
    use std::time::Duration;

    use axum::body::Body;
    use http_body_util::BodyExt;
    use serde_json::{Value, json};
    use tempfile::{TempDir, tempdir};
    use tower::ServiceExt;

    /// Creates a temporary folder with a `served` folder to serve, and a
    /// `secret.txt` file outside of it.
    fn create_folders() -> (TempDir, PathBuf) {
        let parent = tempdir().unwrap();
        let served = parent.path().join("served");
        fs::create_dir(&served).unwrap();
        fs::write(parent.path().join("secret.txt"), "secret").unwrap();
        (parent, served)
    }

    fn set_modified(path: &Path, millis: u64) {
        let modified = UNIX_EPOCH + Duration::from_millis(millis);
        File::open(path).unwrap().set_modified(modified).unwrap();
    }

    async fn send(folder: &Path, request: Request) -> Response {
        let router = router(Root::open(folder).unwrap());
        router.oneshot(request).await.unwrap()
    }

    async fn fetch(folder: &Path, uri: &str) -> Response {
        send(folder, Request::get(uri).body(Body::empty()).unwrap()).await
    }

    async fn read_body(response: Response) -> Vec<u8> {
        let body = response.into_body().collect().await.unwrap();
        body.to_bytes().to_vec()
    }

    fn list(folder: &Path, path: &str) -> Value {
        let entries = Root::open(folder).unwrap().list(Path::new(path));
        serde_json::to_value(entries.unwrap()).unwrap()
    }

    #[test]
    fn reject_serving_anything_but_a_folder() {
        let (parent, _) = create_folders();
        let error = Root::open(&parent.path().join("nope")).err().unwrap();
        assert_eq!(error.kind(), ErrorKind::NotFound);
        let error = Root::open(&parent.path().join("secret.txt")).err().unwrap();
        assert_eq!(error.kind(), ErrorKind::NotADirectory);
    }

    #[test]
    fn list_entries_sorted_by_name() {
        let (_parent, served) = create_folders();
        fs::write(served.join("b.txt"), "hello").unwrap();
        set_modified(&served.join("b.txt"), 1_700_000_000_123);
        fs::create_dir(served.join(".screenshots")).unwrap();
        set_modified(&served.join(".screenshots"), 1_700_000_000_456);
        symlink("b.txt", served.join("a.txt")).unwrap();
        assert_eq!(
            list(&served, ""),
            json!([
                {"name": ".screenshots", "kind": "folder", "size": null, "modified": 1_700_000_000_456_u64},
                {"name": "a.txt", "kind": "file", "size": 5, "modified": 1_700_000_000_123_u64},
                {"name": "b.txt", "kind": "file", "size": 5, "modified": 1_700_000_000_123_u64},
            ])
        );
    }

    #[test]
    fn list_nested_folder() {
        let (_parent, served) = create_folders();
        fs::create_dir_all(served.join("my files/v1.2")).unwrap();
        fs::write(served.join("my files/v1.2/a.txt"), "").unwrap();
        set_modified(&served.join("my files/v1.2/a.txt"), 0);
        assert_eq!(
            list(&served, "my files/v1.2"),
            json!([{"name": "a.txt", "kind": "file", "size": 0, "modified": 0}])
        );
    }

    #[test]
    fn list_entries_that_cannot_be_opened_as_other() {
        let (_parent, served) = create_folders();
        symlink("nope", served.join("broken")).unwrap();
        symlink("../secret.txt", served.join("outside")).unwrap();
        let _listener = UnixListener::bind(served.join("socket")).unwrap();
        let entries = list(&served, "");
        let kinds: Vec<_> = entries
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| (&entry["name"], &entry["kind"], &entry["size"]))
            .collect();
        let (other, null) = (json!("other"), Value::Null);
        assert_eq!(
            kinds,
            [
                (&json!("broken"), &other, &null),
                (&json!("outside"), &other, &null),
                (&json!("socket"), &other, &null),
            ]
        );
    }

    #[tokio::test]
    async fn serve_file_contents_sandboxed() {
        let (_parent, served) = create_folders();
        fs::create_dir(served.join(".screenshots")).unwrap();
        fs::write(served.join(".screenshots/a b.svg"), "<svg/>").unwrap();
        let response = fetch(&served, "/files/.screenshots/a%20b.svg").await;
        assert_eq!(response.status(), StatusCode::OK);
        let headers = response.headers();
        assert_eq!(headers[header::CONTENT_TYPE], "image/svg+xml");
        assert_eq!(headers[header::CONTENT_LENGTH], "6");
        assert_eq!(
            headers[header::CONTENT_SECURITY_POLICY],
            "sandbox allow-same-origin"
        );
        assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert_eq!(headers[header::CACHE_CONTROL], "no-cache");
        assert_eq!(read_body(response).await, b"<svg/>");
    }

    #[tokio::test]
    async fn serve_part_of_file() {
        let (_parent, served) = create_folders();
        fs::write(served.join("a.txt"), "hello").unwrap();
        let request = Request::get("/files/a.txt")
            .header(header::RANGE, "bytes=1-3")
            .body(Body::empty())
            .unwrap();
        let response = send(&served, request).await;
        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(read_body(response).await, b"ell");
    }

    #[tokio::test]
    async fn respond_not_found_on_path_outside_the_served_folder() {
        let (parent, served) = create_folders();
        symlink("../secret.txt", served.join("link.txt")).unwrap();
        symlink("..", served.join("link")).unwrap();
        let absolute = parent.path().join("secret.txt");
        for uri in [
            "/files/../secret.txt",
            "/files/%2E%2E%2Fsecret.txt",
            "/files/link.txt",
            "/files/link/secret.txt",
            &format!("/files/{}", absolute.display()),
        ] {
            let response = fetch(&served, uri).await;
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{uri}");
        }
    }

    #[tokio::test]
    async fn respond_not_found_on_path_that_cannot_be_opened() {
        let (_parent, served) = create_folders();
        fs::create_dir(served.join("folder")).unwrap();
        fs::write(served.join("a.txt"), "").unwrap();
        for uri in [
            "/files/nope",
            "/files/folder",
            "/files/a.txt/nope",
            "/files/%00",
        ] {
            let response = fetch(&served, uri).await;
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{uri}");
        }
    }

    #[test]
    fn refuse_listing_what_is_not_a_folder_inside_the_served_folder() {
        let (_parent, served) = create_folders();
        symlink("..", served.join("link")).unwrap();
        fs::write(served.join("a.txt"), "").unwrap();
        let root = Root::open(&served).unwrap();
        for path in ["..", "link", "/", "nope", "a.txt"] {
            let error = root.list(Path::new(path)).err().unwrap();
            assert_eq!(Error::from(error), Error::Missing, "{path}");
        }
    }

    #[test]
    fn respond_with_status_that_fits_the_error() {
        for (kind, status) in [
            (ErrorKind::PermissionDenied, StatusCode::FORBIDDEN),
            (ErrorKind::Other, StatusCode::INTERNAL_SERVER_ERROR),
        ] {
            let response = Error::from(io::Error::from(kind)).into_response();
            assert_eq!(response.status(), status, "{kind}");
        }
    }
}
