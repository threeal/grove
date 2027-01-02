//! The app's server, serving its web frontend embedded in the binary and
//! keeping it in sync over a WebSocket.

mod app;
mod files;
mod folder;
mod hosts;
mod live;
mod protection;
mod urls;
mod watcher;

use std::io;
use std::path::Path;

use axum::Router;
use axum::http::{StatusCode, Uri, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use include_dir::{Dir, File, include_dir};

use crate::app::App;
use crate::files::Root;

pub use crate::urls::open_urls;

/// The built web frontend, embedded from where the build script builds it.
static WEB: Dir<'static> = include_dir!("$OUT_DIR/web");

/// The web frontend's `index.html`, served for page paths without a matching
/// file.
const INDEX: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/web/index.html"));

/// Creates the router that serves the app's WebSocket, the files in `folder`,
/// and the embedded web frontend.
///
/// The WebSocket at `/api/ws` syncs the listing of each folder in `folder` as
/// `folder:{path}`. Its files are served at `/api/files/{path}`, read-only.
/// Other paths under `/api` get 404.
///
/// Requests for other paths without a matching file fall back to the web
/// frontend's `index.html`, so its client-side router handles them, including
/// unknown paths. Paths whose last segment has a file extension get 404
/// instead, since they ask for a file, not a page, except under `/browse/`
/// and `/view/`, where the rest of a page's path is the path of a folder or an
/// image.
///
/// Every request is refused with 403 unless it's sent to `localhost`, an IP
/// address, or one of the names in `allowed_hosts`. Every response tells
/// browsers to refuse its use by pages of other origins.
///
/// # Errors
///
/// Returns an error if `folder` isn't a folder that can be opened.
pub fn router(folder: &Path, allowed_hosts: &[String]) -> io::Result<Router> {
    let root = Root::open(folder)?;
    let api = Router::new()
        .route("/ws", get(live::upgrade::<App>))
        .fallback(|| async { StatusCode::NOT_FOUND })
        .with_state(live::Server::new(
            App::new(root.clone()),
            env!("CARGO_PKG_VERSION"),
        ))
        .merge(files::router(root));
    let router = Router::new().nest("/api", api).fallback_service(get(serve));
    let router = hosts::refuse_unknown(router, allowed_hosts);
    Ok(protection::refuse_other_origins(router))
}

/// Serves the embedded file at the request's path, or if there's none,
/// `index.html` for a page path and 404 for a file path.
async fn serve(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    match WEB.get_file(path) {
        Some(file) => file_response(file),
        None if is_page(path) => Html(INDEX).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

/// Returns whether `path`, without its leading slash, asks for a page instead
/// of a file.
fn is_page(path: &str) -> bool {
    path.starts_with("browse/")
        || path.starts_with("view/")
        || Path::new(path).extension().is_none()
}

/// Creates a response with `file`'s contents and the content type guessed
/// from its path.
fn file_response(file: &'static File<'static>) -> Response {
    let mime = mime_guess::from_path(file.path()).first_or_octet_stream();
    ([(header::CONTENT_TYPE, mime.as_ref())], file.contents()).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live::testing::Client;
    use axum::body::Body;
    use axum::http::{Method, Request};
    use http_body_util::BodyExt;
    use serde_json::json;
    use tower::ServiceExt;

    /// Creates the app's router, serving the web frontend's `public` folder.
    fn app() -> Router {
        let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/web/public");
        router(Path::new(folder), &[]).unwrap()
    }

    async fn send(app: &Router, method: Method, uri: &str) -> (StatusCode, String, Vec<u8>) {
        let request = Request::builder()
            .method(method)
            .uri(uri)
            .header(header::HOST, "localhost")
            .body(Body::empty())
            .unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let content_type = response
            .headers()
            .get(header::CONTENT_TYPE)
            .map_or_else(String::new, |value| value.to_str().unwrap().to_owned());
        let body = response.into_body().collect().await.unwrap().to_bytes();
        (status, content_type, body.to_vec())
    }

    #[tokio::test]
    async fn serve_app_over_websocket() {
        let path = concat!("/api/ws?version=", env!("CARGO_PKG_VERSION"));
        let mut client = Client::connect(app(), path).await;
        let subscribe = json!({"type": "subscribe", "key": "folder:"});
        client.send(&subscribe).await;
        let sync = client.receive().await;
        assert_eq!(sync["key"], "folder:");
        assert_eq!(sync["value"]["entries"][0]["name"], "react.svg");
    }

    #[test]
    fn reject_serving_missing_folder() {
        assert!(router(Path::new("does/not/exist"), &[]).is_err());
    }

    #[tokio::test]
    async fn serve_file_in_folder() {
        let (status, content_type, _) = send(&app(), Method::GET, "/api/files/react.svg").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(content_type, "image/svg+xml");
    }

    #[tokio::test]
    async fn refuse_unknown_host() {
        for uri in ["/", "/api/ws", "/api/files/react.svg"] {
            let request = Request::builder()
                .uri(uri)
                .header(header::HOST, "example.com")
                .body(Body::empty())
                .unwrap();
            let response = app().oneshot(request).await.unwrap();
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{uri}");
        }
    }

    #[tokio::test]
    async fn refuse_use_by_other_origins() {
        for uri in ["/", "/api/files/react.svg", "/api/files/nope.svg"] {
            let request = Request::builder()
                .uri(uri)
                .header(header::HOST, "localhost")
                .body(Body::empty())
                .unwrap();
            let response = app().oneshot(request).await.unwrap();
            let policy = &response.headers()["cross-origin-resource-policy"];
            assert_eq!(policy, "same-origin", "{uri}");
        }
    }

    #[tokio::test]
    async fn reject_unknown_api_path() {
        let (status, _, _) = send(&app(), Method::GET, "/api/does/not/exist").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn serve_existing_file() {
        let response = send(&app(), Method::GET, "/react.svg").await;
        let file = WEB.get_file("react.svg").unwrap();
        assert_eq!(
            response,
            (
                StatusCode::OK,
                "image/svg+xml".to_owned(),
                file.contents().to_vec()
            )
        );
    }

    #[tokio::test]
    async fn serve_index_on_root() {
        let response = send(&app(), Method::GET, "/").await;
        assert_eq!(
            response,
            (
                StatusCode::OK,
                "text/html; charset=utf-8".to_owned(),
                INDEX.to_vec()
            )
        );
    }

    #[tokio::test]
    async fn fall_back_to_index_on_page_path() {
        for path in [
            "/does/not/exist",
            "/browse/a/v1.2",
            "/browse/a.txt",
            "/view/a.png",
        ] {
            let response = send(&app(), Method::GET, path).await;
            assert_eq!(
                response,
                (
                    StatusCode::OK,
                    "text/html; charset=utf-8".to_owned(),
                    INDEX.to_vec()
                ),
                "{path}"
            );
        }
    }

    #[tokio::test]
    async fn respond_not_found_on_unknown_file() {
        for path in ["/robots.txt", "/assets/index-old.js"] {
            let (status, _, _) = send(&app(), Method::GET, path).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[tokio::test]
    async fn reject_non_get_request() {
        let (status, _, _) = send(&app(), Method::POST, "/").await;
        assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
    }
}
