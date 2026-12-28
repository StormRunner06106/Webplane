use std::error::Error;
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

use tungstenite::{accept_with_config, protocol::WebSocketConfig, Message};

const DEFAULT_PORT: u16 = 8766;
const MAX_CLIENTS: usize = 4;
const MAX_MESSAGE: usize = 64 * 1024;

fn main() -> Result<(), Box<dyn Error>> {
    let port = match std::env::args().nth(1) {
        Some(value) => value.parse::<u16>()?,
        None => DEFAULT_PORT,
    };
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))?;
    println!(
        "Skystrike socket listening on ws://{}",
        listener.local_addr()?
    );

    // Fixed workers keep slow or stalled clients from creating unbounded threads.
    thread::scope(|workers| {
        for _ in 0..MAX_CLIENTS {
            workers.spawn(|| {
                for incoming in listener.incoming() {
                    match incoming {
                        Ok(stream) => {
                            if let Err(err) = serve(stream) {
                                eprintln!("Socket closed: {err}");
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

fn serve(stream: TcpStream) -> Result<(), Box<dyn Error>> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(5)))?;
    let config = WebSocketConfig::default()
        .read_buffer_size(4096)
        .write_buffer_size(0)
        .max_message_size(Some(MAX_MESSAGE))
        .max_frame_size(Some(MAX_MESSAGE));
    let mut socket = accept_with_config(stream, Some(config))?;
    socket
        .get_ref()
        .set_read_timeout(Some(Duration::from_secs(60)))?;

    loop {
        match socket.read()? {
            message @ (Message::Text(_) | Message::Binary(_)) => socket.send(message)?,
            // Tungstenite queues the corresponding pong and close replies.
            Message::Ping(_) => socket.flush()?,
            Message::Close(_) => match socket.flush() {
                Ok(()) | Err(tungstenite::Error::ConnectionClosed) => return Ok(()),
                Err(error) => return Err(error.into()),
            },
            Message::Pong(_) | Message::Frame(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tungstenite::{client, WebSocket};

    // A real ephemeral TCP port keeps these tests independent of the running service.
    fn open() -> (WebSocket<TcpStream>, thread::JoinHandle<bool>) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let addr = listener.local_addr().unwrap();
        let server = thread::spawn(move || serve(listener.accept().unwrap().0).is_ok());
        let stream = TcpStream::connect(addr).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let (client, response) = client(format!("ws://{addr}"), stream).unwrap();
        assert_eq!(response.status(), 101);
        (client, server)
    }

    #[test]
    fn echoes_text_and_binary_then_replies_to_ping_and_close() {
        let (mut socket, server) = open();
        for message in [Message::text("skystrike"), Message::binary(vec![0, 1, 255])] {
            socket.send(message.clone()).unwrap();
            assert_eq!(socket.read().unwrap(), message);
        }
        let payload = tungstenite::Bytes::from_static(&[7, 8]);
        socket.send(Message::Ping(payload.clone())).unwrap();
        assert_eq!(socket.read().unwrap(), Message::Pong(payload));
        socket.close(None).unwrap();
        assert_eq!(socket.read().unwrap(), Message::Close(None));
        assert!(server.join().unwrap());
    }

    #[test]
    fn rejects_oversized_messages() {
        let (mut socket, server) = open();
        socket
            .send(Message::binary(vec![0; MAX_MESSAGE + 1]))
            .unwrap();
        assert!(socket.read().is_err());
        assert!(!server.join().unwrap());
    }
}
