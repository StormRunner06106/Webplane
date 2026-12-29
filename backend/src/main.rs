mod rooms;
mod service;
#[cfg(test)]
mod tests;
mod tracking;

use service::Service;
use std::env;
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const MAX_CLIENTS: usize = 40;

fn main() -> Result<()> {
    let mut port = None;
    let mut play = false;
    let mut lan = false;
    let mut room_origin = None;
    for arg in env::args().skip(1) {
        if arg == "--play" {
            play = true;
        } else if arg == "--lan" {
            lan = true;
        } else if let Some(origin) = arg.strip_prefix("--room-origin=https://") {
            if origin.is_empty() || origin.contains('/') {
                return Err("Supply an HTTPS origin without a path".into());
            }
            room_origin = Some(format!("https://{origin}"));
        } else if port.is_none() {
            port = Some(arg.parse::<u16>()?);
        } else {
            return Err(
                "Usage: skystrike-socket [port] [--play] [--lan] [--room-origin=https://host]"
                    .into(),
            );
        }
    }

    let mut service = Service::load(&backend_dir()?)?;
    service.room_origin = room_origin;
    let address = if lan {
        Ipv4Addr::UNSPECIFIED
    } else {
        Ipv4Addr::LOCALHOST
    };
    let listener = TcpListener::bind((address, port.unwrap_or(8766)))?;
    let port = listener.local_addr()?.port();
    let url = format!("http://127.0.0.1:{port}/");
    println!("Skystrike listening on {url}");
    if lan {
        println!(
            "LAN play enabled. Share http://<this PC's LAN IPv4 address>:{port}/ with your pilots."
        );
    }
    if play {
        if let Err(error) = open_browser(&url) {
            eprintln!("Could not launch a browser ({error}). Open {url} manually.");
        }
    }

    // Bound the number of simultaneous requests, including long-lived WebSockets.
    thread::scope(|workers| {
        for _ in 0..MAX_CLIENTS {
            workers.spawn(|| {
                for incoming in listener.incoming() {
                    match incoming {
                        Ok(stream) => {
                            if let Err(err) = service.serve(stream) {
                                eprintln!("Connection closed: {err}");
                            }
                        }
                        Err(err) => {
                            eprintln!("Could not accept connection: {err}");
                            thread::sleep(Duration::from_millis(100));
                        }
                    }
                }
            });
        }
    });
    Ok(())
}

fn backend_dir() -> Result<PathBuf> {
    let exe = env::current_exe()?;
    let portable = exe.parent().ok_or("Missing executable directory")?;
    if portable.join("mission.json").is_file() {
        return Ok(portable.to_owned());
    }
    Ok(Path::new(env!("CARGO_MANIFEST_DIR")).to_owned())
}

fn open_browser(url: &str) -> std::io::Result<()> {
    #[cfg(windows)]
    let mut command = {
        let mut cmd = Command::new("rundll32.exe");
        cmd.arg("url.dll,FileProtocolHandler");
        cmd
    };
    #[cfg(target_os = "macos")]
    let mut command = Command::new("open");
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut command = Command::new("xdg-open");

    let mut child = command.arg(url).spawn()?;
    thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}
