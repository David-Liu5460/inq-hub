"""One TLS stream per restricted SSH session. No HTTP termination or disk spool."""
import ipaddress
import os
import re
import socket
import sys
import threading


def target(name):
    return name == "web.whatsapp.com" or bool(re.fullmatch(
        r"(?:mmg|media)(?:-[a-z0-9-]{1,57})?(?:\.cdn)?\.whatsapp\.net", name))


def upstream(name):
    if not target(name):
        raise ValueError("unsupported destination")
    for entry in socket.getaddrinfo(name, 443, socket.AF_INET, socket.SOCK_STREAM):
        ip, port = entry[4]
        if not ipaddress.ip_address(ip).is_global:
            continue
        try:
            conn = socket.create_connection((ip, port), timeout=8)
        except OSError:
            continue
        conn.settimeout(180)
        return conn
    raise OSError("unavailable")


def send(conn):
    try:
        while True:
            chunk = os.read(0, 65536)
            if not chunk:
                break
            conn.sendall(chunk)
    except OSError:
        pass
    finally:
        try:
            conn.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def main():
    with upstream(os.environ.get("SSH_ORIGINAL_COMMAND", "")) as conn:
        threading.Thread(target=send, args=(conn,), daemon=True).start()
        while True:
            chunk = conn.recv(65536)
            if not chunk:
                break
            sys.stdout.buffer.write(chunk)
            sys.stdout.buffer.flush()


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError):
        sys.exit(1)
