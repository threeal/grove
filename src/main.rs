//! Runs the app's server, serving its embedded web frontend.
//!
//! The server listens on the address given by the `HOST` and `PORT`
//! environment variables, defaulting to `127.0.0.1` and `3000`, and stops as
//! soon as it receives SIGTERM or SIGINT. It serves the files in the folder
//! given as the first argument, defaulting to the current directory.
//!
//! Requests have to be sent to `localhost`, an IP address, or one of the
//! comma-separated names in the `ALLOWED_HOSTS` environment variable.

use std::path::PathBuf;
use std::{env, io};

use tokio::signal::unix::{SignalKind, signal};

#[tokio::main]
async fn main() -> io::Result<()> {
    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_owned());
    let port = match env::var("PORT") {
        Ok(port) => port
            .parse::<u16>()
            .map_err(|err| io::Error::other(format!("invalid PORT {port:?}: {err}")))?,
        Err(_) => 3000,
    };

    let allowed_hosts: Vec<_> = env::var("ALLOWED_HOSTS")
        .unwrap_or_default()
        .split(',')
        .map(|name| name.trim().to_owned())
        .filter(|name| !name.is_empty())
        .collect();

    let folder = env::args_os()
        .nth(1)
        .map_or_else(|| PathBuf::from("."), PathBuf::from);
    let router = grove::router(&folder, &allowed_hosts)
        .map_err(|err| io::Error::other(format!("can't serve {}: {err}", folder.display())))?;

    // Handled explicitly, since a process running as PID 1, such as in a
    // container, ignores signals it has no handler for.
    let mut terminate = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;

    let listener = tokio::net::TcpListener::bind((host.as_str(), port)).await?;
    println!("Server listening at http://{}", listener.local_addr()?);

    // Stops without waiting for connections to close, since open WebSockets
    // never close on their own and their clients reconnect anyway.
    tokio::select! {
        result = axum::serve(listener, router).into_future() => result,
        _ = terminate.recv() => Ok(()),
        _ = interrupt.recv() => Ok(()),
    }
}
