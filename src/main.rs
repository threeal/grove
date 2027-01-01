//! Runs the app's server from the command line, serving its embedded web
//! frontend.
//!
//! The server stops as soon as it receives SIGTERM or SIGINT.

use std::io;
use std::path::PathBuf;

use clap::{Arg, ArgAction, ArgMatches, Command, value_parser};
use tokio::signal::unix::{SignalKind, signal};

#[tokio::main]
async fn main() {
    if let Err(err) = run(&command().get_matches()).await {
        eprintln!("error: {err}");
        std::process::exit(1);
    }
}

/// Creates the definition of the command and its arguments.
fn command() -> Command {
    Command::new("grove")
        .version(env!("CARGO_PKG_VERSION"))
        .about("Browse the files in a folder from a web browser")
        .arg(
            Arg::new("folder")
                .help("The folder to serve")
                .value_parser(value_parser!(PathBuf))
                .default_value("."),
        )
        .arg(
            Arg::new("host")
                .long("host")
                .value_name("ADDRESS")
                .help("The address to listen on, such as 0.0.0.0 to accept other machines")
                .default_value("127.0.0.1"),
        )
        .arg(
            Arg::new("port")
                .short('p')
                .long("port")
                .value_name("PORT")
                .help("The port to listen on")
                .value_parser(value_parser!(u16))
                .default_value("3000"),
        )
        .arg(
            Arg::new("allow-host")
                .long("allow-host")
                .value_name("NAME")
                .help("A host name to allow opening the app by, besides localhost and IP addresses; can be repeated")
                .action(ArgAction::Append),
        )
}

/// Runs the server as set by the arguments until it's told to stop.
async fn run(matches: &ArgMatches) -> io::Result<()> {
    let folder: &PathBuf = matches.get_one("folder").expect("folder has a default");
    let host: &String = matches.get_one("host").expect("host has a default");
    let port: u16 = *matches.get_one("port").expect("port has a default");
    let allowed_hosts: Vec<String> = matches
        .get_many("allow-host")
        .unwrap_or_default()
        .cloned()
        .collect();

    let router = grove::router(folder, &allowed_hosts)
        .map_err(|err| io::Error::other(format!("can't serve {}: {err}", folder.display())))?;

    // Handled explicitly, since a process running as PID 1, such as in a
    // container, ignores signals it has no handler for.
    let mut terminate = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;

    let listener = tokio::net::TcpListener::bind((host.as_str(), port))
        .await
        .map_err(|err| io::Error::other(format!("can't listen on {host} port {port}: {err}")))?;
    println!("Server listening at http://{}", listener.local_addr()?);

    // Stops without waiting for connections to close, since open WebSockets
    // never close on their own and their clients reconnect anyway.
    tokio::select! {
        result = axum::serve(listener, router).into_future() => result,
        _ = terminate.recv() => Ok(()),
        _ = interrupt.recv() => Ok(()),
    }
}
