//! The headers that keep pages of other origins from using the server's
//! responses.

use axum::Router;
use axum::http::{HeaderValue, header};
use axum::middleware::map_response;
use axum::response::Response;

/// Makes `router` tell browsers to refuse the use of its responses by pages of
/// other origins, such as in an image or a frame.
///
/// Without this, any website open in a user's browser could show the server's
/// files in its own page, and tell which ones exist by whether they load.
pub fn refuse_other_origins(router: Router) -> Router {
    router.layer(map_response(protect))
}

/// Adds the headers that refuse other origins to `response`.
async fn protect(mut response: Response) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        "cross-origin-resource-policy",
        HeaderValue::from_static("same-origin"),
    );
    // Added next to any policy that the response already has, since browsers
    // enforce all of them.
    headers.append(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("frame-ancestors 'self'"),
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use axum::routing::get;
    use tower::ServiceExt;

    #[tokio::test]
    async fn keep_the_policy_of_the_response() {
        let sandboxed = || async { [(header::CONTENT_SECURITY_POLICY, "sandbox")] };
        let router = refuse_other_origins(Router::new().route("/", get(sandboxed)));
        let response = router.oneshot(Request::new(Body::empty())).await.unwrap();
        let headers = response.headers();
        assert_eq!(headers["cross-origin-resource-policy"], "same-origin");
        let policies: Vec<_> = headers
            .get_all(header::CONTENT_SECURITY_POLICY)
            .iter()
            .collect();
        assert_eq!(policies, ["sandbox", "frame-ancestors 'self'"]);
    }
}
