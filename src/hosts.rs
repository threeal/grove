//! The check that requests are sent to a host the server is known by.

use std::net::IpAddr;
use std::sync::Arc;

use axum::Router;
use axum::extract::{Request, State};
use axum::http::uri::Authority;
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::{IntoResponse, Response};

/// Makes `router` refuse requests with 403 Forbidden unless their `Host` is
/// `localhost`, an IP address, or one of the `allowed` names, on any port.
///
/// Without this check, any website could read the server's responses from a
/// user's browser by pointing its own domain at the server's address, known as
/// DNS rebinding. That takes a domain name, so IP addresses are safe to accept.
pub fn refuse_unknown(router: Router, allowed: &[String]) -> Router {
    let allowed: Arc<[String]> = allowed.into();
    router.layer(from_fn_with_state(allowed, check))
}

/// Passes `request` on if its host is known, or refuses it otherwise.
async fn check(State(allowed): State<Arc<[String]>>, request: Request, next: Next) -> Response {
    if is_known(request.headers(), &allowed) {
        next.run(request).await
    } else {
        let message = "This host name isn't allowed. Use the server's IP address instead, or allow the name when starting the server.\n";
        (StatusCode::FORBIDDEN, message).into_response()
    }
}

/// Returns whether the `Host` in `headers` is `localhost`, an IP address, or
/// one of the `allowed` names.
fn is_known(headers: &HeaderMap, allowed: &[String]) -> bool {
    let authority = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .and_then(|host| host.parse::<Authority>().ok());
    authority.is_some_and(|authority| {
        let host = authority.host();
        // An IPv6 address is wrapped in brackets.
        let address = host.trim_start_matches('[').trim_end_matches(']');
        address.parse::<IpAddr>().is_ok()
            || host.eq_ignore_ascii_case("localhost")
            || allowed.iter().any(|name| host.eq_ignore_ascii_case(name))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn is_host_known(host: &'static str) -> bool {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_static(host));
        is_known(&headers, &["files.example.com".to_owned()])
    }

    #[test]
    fn accept_known_hosts() {
        for host in [
            "localhost",
            "Localhost:3000",
            "127.0.0.1:3000",
            "192.168.1.2",
            "[::1]:3000",
            "files.example.com",
            "Files.Example.com:8080",
        ] {
            assert!(is_host_known(host), "{host}");
        }
    }

    #[test]
    fn reject_unknown_hosts() {
        for host in [
            "",
            "example.com",
            "evil.files.example.com",
            "localhost.example.com",
            "127.0.0.1.example.com:3000",
            "not a host",
        ] {
            assert!(!is_host_known(host), "{host}");
        }
    }

    #[test]
    fn reject_missing_host() {
        assert!(!is_known(&HeaderMap::new(), &[]));
    }
}
