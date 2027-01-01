//! The app's server, serving its web frontend embedded in the binary and
//! keeping it in sync over a WebSocket.

mod counter;
mod files;
mod hosts;
mod live;

use std::io;
use std::path::Path;

use axum::Router;
use axum::http::{StatusCode, Uri, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use include_dir::{Dir, File, include_dir};

use crate::counter::Counter;

/// The built web frontend, embedded from where the build script builds it.
static WEB: Dir<'static> = include_dir!("$OUT_DIR/web");

/// The web frontend's `index.html`, served for page paths without a matching
/// file.
const INDEX: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/web/index.html"));

/// Creates the router that serves the app's WebSocket, the files in `folder`,
/// and the embedded web frontend.
///
/// The WebSocket at `/api/ws` serves the `counter.increment` call and the
/// `counter` synced object, kept in memory and starting from zero. The
/// folders in `folder` are listed at `/api/folders/{path}` and its files are
/// served at `/api/files/{path}`, both read-only. Other paths under `/api` get
/// 404.
///
/// Requests for other paths without a matching file fall back to the web
/// frontend's `index.html`, so its client-side router handles them, including
/// unknown paths. Paths whose last segment has a file extension get 404
/// instead, since they ask for a file, not a page.
///
/// Every request is refused with 403 unless it's sent to `localhost`, an IP
/// address, or one of the names in `allowed_hosts`.
///
/// # Errors
///
/// Returns an error if `folder` isn't a folder that can be opened.
pub fn router(folder: &Path, allowed_hosts: &[String]) -> io::Result<Router> {
    let api = Router::new()
        .route("/ws", get(live::upgrade::<Counter>))
        .fallback(|| async { StatusCode::NOT_FOUND })
        .with_state(live::Server::new(
            Counter::default(),
            env!("CARGO_PKG_VERSION"),
        ))
        .merge(files::router(folder)?);
    let router = Router::new().nest("/api", api).fallback_service(get(serve));
    Ok(hosts::refuse_unknown(router, allowed_hosts))
}

/// Serves the embedded file at the request's path, or if there's none,
/// `index.html` for a page path and 404 for a file path.
async fn serve(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    match WEB.get_file(path) {
        Some(file) => file_response(file),
        None if Path::new(path).extension().is_some() => StatusCode::NOT_FOUND.into_response(),
        None => Html(INDEX).into_response(),
    }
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
    async fn serve_counter_over_websocket() {
        let path = concat!("/api/ws?version=", env!("CARGO_PKG_VERSION"));
        let mut client = Client::connect(app(), path).await;
        client
            .send(&json!({"type": "subscribe", "key": "counter"}))
            .await;
        let sync = json!({"type": "sync", "key": "counter", "value": 0});
        assert_eq!(client.receive().await, sync);
        let call = json!({"type": "call", "id": 1, "method": "counter.increment"});
        client.send(&call).await;
        let sync = json!({"type": "sync", "key": "counter", "value": 1});
        assert_eq!(client.receive().await, sync);
        let result = json!({"type": "result", "id": 1, "value": null});
        assert_eq!(client.receive().await, result);
    }

    #[test]
    fn reject_serving_missing_folder() {
        assert!(router(Path::new("does/not/exist"), &[]).is_err());
    }

    #[tokio::test]
    async fn serve_folder_over_http() {
        let (status, _, body) = send(&app(), Method::GET, "/api/folders/").await;
        assert_eq!(status, StatusCode::OK);
        let entries: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(entries[0]["name"], "react.svg");
        let (status, content_type, _) = send(&app(), Method::GET, "/api/files/react.svg").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(content_type, "image/svg+xml");
    }

    #[tokio::test]
    async fn refuse_unknown_host() {
        for uri in ["/", "/api/ws", "/api/folders/", "/api/files/react.svg"] {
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
    async fn fall_back_to_index_on_unknown_path() {
        let response = send(&app(), Method::GET, "/does/not/exist").await;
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
