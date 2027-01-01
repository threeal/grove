//! The URLs that the app can be opened at.

use std::net::{IpAddr, SocketAddr};

/// Returns the URLs that a server listening on `address` can be opened at, for
/// a machine with the given `interfaces` addresses.
///
/// An unspecified address, such as `0.0.0.0`, stands for every address of the
/// machine, where the IPv6 one also covers IPv4. IPv6 link-local addresses are
/// left out, since browsers can't open them.
#[must_use]
pub fn open_urls(address: SocketAddr, interfaces: &[IpAddr]) -> Vec<String> {
    let mut ips = if address.ip().is_unspecified() {
        interfaces
            .iter()
            .copied()
            .filter(|ip| match ip {
                IpAddr::V4(_) => true,
                IpAddr::V6(ip) => address.is_ipv6() && !ip.is_unicast_link_local(),
            })
            .collect()
    } else {
        vec![address.ip()]
    };
    ips.sort_unstable();
    ips.dedup();
    ips.into_iter()
        .map(|ip| format!("http://{}", SocketAddr::new(ip, address.port())))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn urls(address: &str) -> Vec<String> {
        let interfaces =
            ["fe80::1", "fd00::2", "::1", "192.168.1.2", "127.0.0.1"].map(|ip| ip.parse().unwrap());
        open_urls(address.parse().unwrap(), &interfaces)
    }

    #[test]
    fn return_every_address_on_unspecified_ipv6() {
        assert_eq!(
            urls("[::]:3000"),
            [
                "http://127.0.0.1:3000",
                "http://192.168.1.2:3000",
                "http://[::1]:3000",
                "http://[fd00::2]:3000",
            ]
        );
    }

    #[test]
    fn return_only_ipv4_addresses_on_unspecified_ipv4() {
        assert_eq!(
            urls("0.0.0.0:80"),
            ["http://127.0.0.1:80", "http://192.168.1.2:80"]
        );
    }

    #[test]
    fn return_only_the_address_listened_on() {
        assert_eq!(urls("192.168.1.2:3000"), ["http://192.168.1.2:3000"]);
    }
}
