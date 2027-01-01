//! Runs the app's server from the command line, serving its embedded web
//! frontend.
//!
//! The server stops as soon as it receives SIGTERM or SIGINT.

use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::PathBuf;

use clap::{Arg, ArgAction, ArgMatches, Command, value_parser};
use tokio::net::TcpListener;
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
                .help("The address to listen on, such as 127.0.0.1 to refuse other machines [default: every address]"),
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
    let host: Option<&String> = matches.get_one("host");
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

    let listener = listen(host.map(String::as_str), port).await?;
    let interfaces: Vec<IpAddr> = if_addrs::get_if_addrs()?
        .iter()
        .map(if_addrs::Interface::ip)
        .collect();
    println!("Listening on:");
    for url in grove::open_urls(listener.local_addr()?, &interfaces) {
        println!("  {url}");
    }

    // Stops without waiting for connections to close, since open WebSockets
    // never close on their own and their clients reconnect anyway.
    tokio::select! {
        result = axum::serve(listener, router).into_future() => result,
        _ = terminate.recv() => Ok(()),
        _ = interrupt.recv() => Ok(()),
    }
}

/// Listens on `host` at `port`, or on every address of the machine if there's
/// no host.
async fn listen(host: Option<&str>, port: u16) -> io::Result<TcpListener> {
    if let Some(host) = host {
        TcpListener::bind((host, port))
            .await
            .map_err(|err| io::Error::other(format!("can't listen on {host} port {port}: {err}")))
    } else {
        // The unspecified IPv6 address also accepts IPv4 connections, but
        // can't be listened on if the machine has IPv6 disabled.
        match TcpListener::bind((Ipv6Addr::UNSPECIFIED, port)).await {
            Ok(listener) => Ok(listener),
            Err(_) => TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))
                .await
                .map_err(|err| io::Error::other(format!("can't listen on port {port}: {err}"))),
        }
    }
}
