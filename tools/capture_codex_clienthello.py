#!/usr/bin/env python3
"""Capture the reviewed official Codex client's TLS ClientHello and HTTP/2 opening frames.

The baseline is data, not a test: it pins what the official executable actually
sends so the gateway's compatibility profile can be generated from evidence
instead of being transcribed by hand. Run it inside the validation container
with the pinned Linux artifact, for example:

    python3 tools/capture_codex_clienthello.py \
        --binary /work/codex-aarch64-unknown-linux-musl \
        --version 0.177.4 \
        --out backend/internal/pkg/tlsfingerprint/testdata/codex-0.177.4-tls-baseline.json

The capture server terminates TLS on 127.0.0.1:443 with a throwaway CA, reads
the client's plaintext HTTP/2 preface and opening frames, and then closes the
connection. It never needs provider credentials or a real upstream: the client
is pointed at https://chatgpt.com/backend-api/codex and trusts the throwaway CA
through SSL_CERT_FILE, so no system trust store is modified.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

CODEX_HOME_TEMPLATE = """\
model_provider = "capture"
model = "{model}"

[model_providers.capture]
name = "capture"
base_url = "https://chatgpt.com/backend-api/codex"
wire_api = "responses"
env_key = "CAPTURE_TOKEN"
requires_openai_auth = {requires_openai_auth}
request_max_retries = 0
stream_max_retries = 0
"""

PROMPT = "Return exactly capture-ok. Do not run tools."


def capture_jwt(user: str, workspace: str) -> str:
    """Build an unsigned token with the claims the client reads, valid far ahead."""
    claims = {
        "sub": user,
        "exp": 4102444800,
        "https://api.openai.com/auth": {
            "chatgpt_account_id": workspace,
            "chatgpt_user_id": user,
        },
    }
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    return f"e30.{payload}.capture"
DEFAULT_MODEL = "gpt-6.1-sol"

# TLS 1.3 / 1.2 GREASE values are 0x?a?a. JA3/JA4 exclude them.
def is_grease(value: int) -> bool:
    return (value & 0x0F0F) == 0x0A0A and (value >> 8) == (value & 0xFF)


@dataclass
class ClientHello:
    legacy_version: int = 0
    cipher_suites: list[int] = field(default_factory=list)
    extensions: list[int] = field(default_factory=list)
    supported_versions: list[int] = field(default_factory=list)
    supported_groups: list[int] = field(default_factory=list)
    point_formats: list[int] = field(default_factory=list)
    signature_algorithms: list[int] = field(default_factory=list)
    alpn: list[str] = field(default_factory=list)
    key_share_groups: list[int] = field(default_factory=list)
    key_share_lengths: list[int] = field(default_factory=list)
    psk_modes: list[int] = field(default_factory=list)
    compress_cert_algorithms: list[int] = field(default_factory=list)
    server_name: str = ""
    grease: int = 0
    handshake_completed: bool = False
    http2: dict = field(default_factory=dict)


def _u16(buf: bytes, off: int) -> int:
    return struct.unpack_from("!H", buf, off)[0]


def _u16_list(buf: bytes) -> list[int]:
    return [_u16(buf, i) for i in range(0, len(buf) - 1, 2)]


def parse_client_hello(record: bytes) -> ClientHello:
    """Parse the first ClientHello from a TLS record layer buffer."""
    hello = ClientHello()
    # Record header: type(1) version(2) length(2).
    if len(record) < 6 or record[0] != 0x16:
        raise ValueError("not a TLS handshake record")
    body = record[5 : 5 + _u16(record, 3)]
    if not body or body[0] != 0x01:
        raise ValueError("first handshake message is not ClientHello")
    hello_len = int.from_bytes(body[1:4], "big")
    msg = body[4 : 4 + hello_len]
    hello.legacy_version = _u16(msg, 0)
    off = 2 + 32  # legacy_version + random
    session_id_len = msg[off]
    off += 1 + session_id_len
    cs_len = _u16(msg, off)
    off += 2
    hello.cipher_suites = _u16_list(msg[off : off + cs_len])
    off += cs_len
    comp_len = msg[off]
    off += 1 + comp_len
    if off >= len(msg):
        return hello
    ext_total = _u16(msg, off)
    off += 2
    end = min(off + ext_total, len(msg))
    while off + 4 <= end:
        ext_type = _u16(msg, off)
        ext_len = _u16(msg, off + 2)
        data = msg[off + 4 : off + 4 + ext_len]
        off += 4 + ext_len
        hello.extensions.append(ext_type)
        if is_grease(ext_type):
            hello.grease += 1
            continue
        if ext_type == 0:  # server_name
            if len(data) >= 5:
                name_len = _u16(data, 3)
                hello.server_name = data[5 : 5 + name_len].decode("ascii", "replace")
        elif ext_type == 10:  # supported_groups
            hello.supported_groups = _u16_list(data[2:]) if len(data) >= 2 else []
        elif ext_type == 11:  # ec_point_formats
            hello.point_formats = list(data[1:]) if len(data) >= 1 else []
        elif ext_type == 13:  # signature_algorithms
            hello.signature_algorithms = _u16_list(data[2:]) if len(data) >= 2 else []
        elif ext_type == 16:  # alpn
            protos, i = [], 2
            while i < len(data):
                plen = data[i]
                protos.append(data[i + 1 : i + 1 + plen].decode("ascii", "replace"))
                i += 1 + plen
            hello.alpn = protos
        elif ext_type == 27:  # compress_certificate
            hello.compress_cert_algorithms = _u16_list(data[1:]) if len(data) >= 1 else []
        elif ext_type == 43:  # supported_versions
            hello.supported_versions = _u16_list(data[1:]) if len(data) >= 1 else []
        elif ext_type == 45:  # psk_key_exchange_modes
            hello.psk_modes = list(data[1:]) if len(data) >= 1 else []
        elif ext_type == 51:  # key_share
            if len(data) >= 2:
                i, stop = 2, len(data)
                while i + 4 <= stop:
                    hello.key_share_groups.append(_u16(data, i))
                    klen = _u16(data, i + 2)
                    hello.key_share_lengths.append(klen)
                    i += 4 + klen
    hello.grease += sum(1 for c in hello.cipher_suites if is_grease(c))
    return hello


def ja3(hello: ClientHello) -> tuple[str, str]:
    def keep(values):
        return [v for v in values if not is_grease(v)]

    raw = ",".join(
        [
            str(hello.legacy_version),
            "-".join(str(c) for c in keep(hello.cipher_suites)),
            "-".join(str(e) for e in keep(hello.extensions)),
            "-".join(str(g) for g in keep(hello.supported_groups)),
            "-".join(str(p) for p in hello.point_formats),
        ]
    )
    return raw, hashlib.md5(raw.encode()).hexdigest()


def ja4(hello: ClientHello) -> str:
    ciphers = [c for c in hello.cipher_suites if not is_grease(c)]
    exts = [e for e in hello.extensions if not is_grease(e)]
    # SNI and ALPN are excluded from the extension hash: SNI is represented by
    # d/i and ALPN by the prefix, per the JA4 specification. The remaining
    # extensions are sorted, because the official client permutes their wire
    # order on every connection (see extension_order_randomized in the baseline).
    ext_hash_input = sorted(e for e in exts if e not in (0, 16))
    version = "13" if 0x0304 in hello.supported_versions else "12"
    transport = "t"
    sni = "d" if hello.server_name else "i"
    alpn = ""
    if hello.alpn:
        first = hello.alpn[0]
        alpn = (first[0] + first[-1]) if len(first) > 1 else first + first
    cipher_hash = hashlib.sha256(",".join(f"{c:04x}" for c in ciphers).encode()).hexdigest()[:12]
    ext_hash = hashlib.sha256(",".join(f"{e:04x}" for e in ext_hash_input).encode()).hexdigest()[:12]
    prefix = f"{transport}{version}{sni}{len(ciphers):02d}{len(exts):02d}{alpn}"
    return f"{prefix}_{cipher_hash}_{ext_hash}"


def http2_frame(frame_type: int, flags: int, stream_id: int, payload: bytes) -> bytes:
    return (
        len(payload).to_bytes(3, "big")
        + bytes([frame_type, flags])
        + (stream_id & 0x7FFFFFFF).to_bytes(4, "big")
        + payload
    )


def hpack_indexed_static(index: int) -> bytes:
    """Encode an indexed static-table header field, e.g. 8 for :status 200."""
    return bytes([0x80 | index])


def hpack_literal_static_name(index: int, value: bytes) -> bytes:
    """Encode a literal header field that reuses a static-table name."""
    prefix = bytes([index]) if index < 15 else bytes([0x0F, index - 15])
    return prefix + bytes([len(value)]) + value


def write_http2_response(conn: ssl.SSLSocket, stream_id: int, body: bytes) -> None:
    """Answer one request so the client proceeds to its next request.

    Only static-table indices are used, so no HPACK encoder is needed here:
    8 is ":status: 200" and 31 is the "content-type" name.
    """
    block = hpack_indexed_static(8) + hpack_literal_static_name(31, b"application/json")
    conn.sendall(http2_frame(0x1, 0x4, stream_id, block))
    conn.sendall(http2_frame(0x0, 0x1, stream_id, body))


def read_http2_opening(conn: ssl.SSLSocket, response_body: bytes = b'{"models":[]}') -> dict:
    """Read the client preface, then its request HEADERS frames.

    A models lookup and a Responses POST can use separate connections. Keep
    the blocks in wire order and let the HPACK tests select POST requests.
    """
    preface = b""
    while len(preface) < 24:
        chunk = conn.recv(24 - len(preface))
        if not chunk:
            return {"preface_received": False, "settings": [], "settings_order": []}
        preface += chunk
    result = {"preface": preface.decode("latin-1"), "settings": [], "settings_order": []}
    # Send the server SETTINGS first: hyper may hold the request HEADERS until it
    # has seen them, and only the client's own opening frames are the baseline.
    conn.sendall(b"\x00\x00\x00\x04\x00\x00\x00\x00\x00")
    order, frames = [], []
    in_progress = None  # accumulates a HEADERS block split across CONTINUATION
    request_blocks: list[dict] = []
    answered: set[int] = set()
    conn.settimeout(10.0)
    while len(frames) < 24:
        header = b""
        while len(header) < 9:
            chunk = conn.recv(9 - len(header))
            if not chunk:
                break
            header += chunk
        if len(header) < 9:
            break
        length = int.from_bytes(header[0:3], "big")
        frame_type = header[3]
        flags = header[4]
        stream_id = int.from_bytes(header[5:9], "big") & 0x7FFFFFFF
        payload = b""
        while len(payload) < length:
            chunk = conn.recv(length - len(payload))
            if not chunk:
                break
            payload += chunk
        if frame_type == 0x4 and not (flags & 0x1):  # SETTINGS, not ACK
            entries = []
            for i in range(0, len(payload) - 5, 6):
                sid = int.from_bytes(payload[i : i + 2], "big")
                value = int.from_bytes(payload[i + 2 : i + 6], "big")
                entries.append({"id": sid, "value": value})
                order.append(sid)
            result["settings"] = entries
            result["settings_order"] = order
            frames.append("SETTINGS")
            # Acknowledge so the client keeps the connection usable.
            conn.sendall(b"\x00\x00\x00\x04\x01\x00\x00\x00\x00")
        elif frame_type == 0x8:
            result["window_update"] = int.from_bytes(payload, "big")
            frames.append("WINDOW_UPDATE")
        elif frame_type == 0x1:  # HEADERS
            in_progress = {
                "stream_id": stream_id,
                "flags": flags,
                "length": length,
                "block": payload,
            }
            frames.append("HEADERS")
        elif frame_type == 0x9 and in_progress is not None:  # CONTINUATION
            in_progress["block"] += payload
            frames.append("CONTINUATION")
        else:
            frames.append(f"type-{frame_type}")
        if in_progress is not None and flags & 0x4:  # END_HEADERS
            in_progress["block_hex"] = in_progress.pop("block").hex()
            in_progress["block_prefix_hex"] = in_progress["block_hex"][:128]
            request_blocks.append(in_progress)
            if stream_id not in answered:
                answered.add(stream_id)
                write_http2_response(conn, stream_id, response_body)
            in_progress = None
        # Bound each connection; other connections are collected separately.
        if len(request_blocks) >= 2:
            break
    result["request_headers"] = request_blocks
    if request_blocks:
        result["headers_frame"] = request_blocks[0]
    result["frames"] = frames
    return result


def start_capture_server(cert: Path, key: Path, hello_out: dict, ready: threading.Event,
                         done: threading.Event | None = None) -> socket.socket:
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(certfile=str(cert), keyfile=str(key))
    ctx.set_alpn_protocols(["h2", "http/1.1"])
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", 443))
    listener.listen(8)
    ready.set()

    collected: list[dict] = []

    def handle(raw: socket.socket, first: bool) -> None:
        raw.settimeout(20.0)
        try:
            peek = raw.recv(4096, socket.MSG_PEEK)
            hello = parse_client_hello(peek)
            conn = ctx.wrap_socket(raw, server_side=True)
            hello.handshake_completed = True
            if first:
                hello_out["hello"] = hello
                hello_out["negotiated_alpn"] = conn.selected_alpn_protocol()
            hello.http2 = read_http2_opening(conn)
            collected.extend(hello.http2.get("request_headers") or [])
            conn.close()
        except Exception as exc:  # noqa: BLE001 - capture diagnostics belong in the baseline
            if first:
                hello_out["error"] = f"{type(exc).__name__}: {exc}"
        finally:
            try:
                raw.close()
            except OSError:
                pass

    def serve() -> None:
        # The models lookup and the Responses request may travel on separate
        # connections, so keep accepting until the client stops dialing.
        deadline = time.time() + 40
        first = True
        while time.time() < deadline and len(collected) < 6:
            remaining = max(0.1, deadline - time.time())
            listener.settimeout(remaining)
            try:
                raw, _ = listener.accept()
            except (socket.timeout, OSError):
                break
            handler = threading.Thread(target=handle, args=(raw, first), daemon=True)
            handler.start()
            handler.join(25 if first else 15)
            first = False
        hello_out["request_headers"] = collected
        try:
            listener.close()
        except OSError:
            pass
        if done is not None:
            done.set()

    threading.Thread(target=serve, daemon=True).start()
    return listener


def make_material(workdir: Path) -> tuple[Path, Path]:
    ca_key, ca_crt = workdir / "ca.key", workdir / "ca.crt"
    leaf_key, leaf_csr, leaf_crt = workdir / "leaf.key", workdir / "leaf.csr", workdir / "leaf.crt"
    ext = workdir / "leaf.ext"
    ext.write_text(
        "subjectAltName=DNS:chatgpt.com,DNS:*.chatgpt.com\n"
        "basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\n"
        "extendedKeyUsage=serverAuth\n",
        encoding="utf-8",
    )
    run = lambda *args: subprocess.run(args, check=True, capture_output=True)  # noqa: E731
    run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
        "-keyout", str(ca_key), "-out", str(ca_crt), "-subj", "/CN=capture-ca")
    run("openssl", "req", "-newkey", "rsa:2048", "-nodes",
        "-keyout", str(leaf_key), "-out", str(leaf_csr), "-subj", "/CN=chatgpt.com")
    run("openssl", "x509", "-req", "-in", str(leaf_csr), "-CA", str(ca_crt),
        "-CAkey", str(ca_key), "-CAcreateserial", "-days", "1",
        "-out", str(leaf_crt), "-extfile", str(ext))
    return ca_crt, leaf_crt


def run_client(binary: Path, home: Path, work: Path, ca: Path, model: str, token: str) -> dict:
    prompt = work / "prompt.txt"
    prompt.write_text(PROMPT, encoding="utf-8")
    env = {
        "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "HOME": str(home),
        "CODEX_HOME": str(home),
        "TMPDIR": str(work),
        "LANG": "C.UTF-8",
        "TERM": "xterm-256color",
        "NO_PROXY": "*",
        "no_proxy": "*",
        "SSL_CERT_FILE": str(ca),
        "CAPTURE_TOKEN": token,
    }
    argv = [
        str(binary), "exec", "--json", "--ephemeral", "--skip-git-repo-check",
        "-c", "project_root_markers=[]", "--model", model, "-",
    ]
    proc_result: dict = {}
    try:
        proc = subprocess.run(argv, cwd=work, env=env, input=PROMPT.encode(),
                              capture_output=True, timeout=45)
        proc_result = {
            "exit_code": proc.returncode,
            "stdout_bytes": len(proc.stdout),
            "stderr_bytes": len(proc.stderr),
        }
    except subprocess.TimeoutExpired as exc:
        # The client keeps the turn open after the capture server hangs up; the
        # opening frames are already recorded, so a timeout still yields a
        # complete baseline.
        proc_result = {
            "exit_code": None,
            "timed_out": True,
            "stdout_bytes": len(exc.stdout or b""),
            "stderr_bytes": len(exc.stderr or b""),
        }
    return proc_result


def capture_once(binary: Path, ca: Path, leaf: Path, home: Path, work: Path, model: str) -> dict:
    """Run one client process and return everything the baseline needs."""
    captured: dict = {}
    ready = threading.Event()
    done = threading.Event()
    start_capture_server(leaf, leaf.parent / "leaf.key", captured, ready, done)
    ready.wait(5)
    run_info = run_client(binary, home, work, ca, model, "capture-token")
    # The client may exit before the accept loop stops dialing; wait for the
    # server so every captured request block reaches the baseline.
    done.wait(45)
    return {"captured": captured, "hello": captured.get("hello"), "run": run_info}


# Fields that must be byte-stable across samples. The official client permutes
# its extension order on every connection, so extensions and the JA3 they feed
# are sampled instead of required to match.
def stable_fields(hello: ClientHello, captured: dict) -> dict:
    """Return the fields that must not vary between two captures of one version.

    The extension order is excluded on purpose: the official client permutes it on
    every connection, so only the extension set is a stable contract.
    """
    return {
        "server_name": hello.server_name,
        "legacy_version": hello.legacy_version,
        "cipher_suites": hello.cipher_suites,
        "supported_versions": hello.supported_versions,
        "supported_groups": hello.supported_groups,
        "point_formats": hello.point_formats,
        "signature_algorithms": hello.signature_algorithms,
        "alpn": hello.alpn,
        "key_share_groups": hello.key_share_groups,
        "key_share_lengths": hello.key_share_lengths,
        "psk_modes": hello.psk_modes,
        "compress_cert_algorithms": hello.compress_cert_algorithms,
        "grease_count": hello.grease,
        "handshake_completed": hello.handshake_completed,
        "negotiated_alpn": captured.get("negotiated_alpn", ""),
    }


STABLE_TLS_FIELDS = (
    "server_name", "legacy_version", "cipher_suites", "supported_versions",
    "supported_groups", "point_formats", "signature_algorithms", "alpn",
    "key_share_groups", "key_share_lengths", "psk_modes",
    "compress_cert_algorithms", "grease_count", "handshake_completed",
    "negotiated_alpn",
)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--version", required=True, help="expected binary version, e.g. 0.177.4")
    parser.add_argument("--auth-mode", choices=("apikey", "oauth"), default="apikey",
                        help="apikey keeps env_key auth; oauth sends the ChatGPT account headers")
    parser.add_argument("--samples", type=int, default=3,
                        help="connections to capture; extension order is permuted per connection")
    args = parser.parse_args()

    if not args.binary.is_file():
        print(f"binary not found: {args.binary}", file=sys.stderr)
        return 2
    if args.samples < 1:
        print("--samples must be at least 1", file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="codex-capture-") as tmp:
        root = Path(tmp)
        home, work = root / "home", root / "workspace"
        home.mkdir()
        work.mkdir()
        args.binary = args.binary.resolve()
        try:
            probe = subprocess.run(
                [str(args.binary), "--version"], cwd=work, timeout=10,
                env={"HOME": str(home), "CODEX_HOME": str(home), "PATH": os.defpath},
                capture_output=True, check=True,
            )
        except (OSError, subprocess.SubprocessError):
            print("cannot verify Codex CLI version", file=sys.stderr)
            return 2
        if not args.version or probe.stdout.strip() != f"codex-cli {args.version}".encode():
            print("Codex CLI version does not match --version", file=sys.stderr)
            return 2
        ca, leaf = make_material(root)
        requires_openai_auth = "true" if args.auth_mode == "oauth" else "false"
        (home / "config.toml").write_text(
            CODEX_HOME_TEMPLATE.format(model=args.model, requires_openai_auth=requires_openai_auth),
            encoding="utf-8",
        )
        if args.auth_mode == "oauth":
            # Structurally valid but unsigned tokens: the client only needs them
            # to select the ChatGPT backend header set, and the capture server
            # answers 401 after the opening frames are already recorded.
            (home / "auth.json").write_text(json.dumps({
                "tokens": {
                    "id_token": capture_jwt("user-capture", "workspace-capture"),
                    "access_token": capture_jwt("user-capture", "workspace-capture"),
                    "refresh_token": "capture-refresh",
                    "account_id": "workspace-capture",
                },
                "last_refresh": "2100-01-01T00:00:00Z",
            }), encoding="utf-8")
        else:
            (home / "auth.json").write_text(json.dumps({"OPENAI_API_KEY": "capture"}), encoding="utf-8")

        samples = []
        for index in range(args.samples):
            sample = capture_once(args.binary, ca, leaf, home, work, args.model)
            if sample["hello"] is None:
                print(f"no ClientHello captured on sample {index + 1}", file=sys.stderr)
                print(json.dumps(sample["captured"], indent=2), file=sys.stderr)
                return 3
            samples.append(sample)

        first = samples[0]
        hello: ClientHello = first["hello"]
        reference = stable_fields(hello, first["captured"])
        for index, sample in enumerate(samples[1:], start=2):
            other_fields = stable_fields(sample["hello"], sample["captured"])
            for field in STABLE_TLS_FIELDS:
                if reference[field] != other_fields[field]:
                    print(f"sample {index} changed {field}: {reference[field]!r} != {other_fields[field]!r}", file=sys.stderr)
                    return 4

        header_blocks = [
            block
            for sample in samples
            for block in (sample["captured"].get("request_headers") or [])
        ]
        if not header_blocks:
            # The header order is a tested contract (CodexHeaderOrder), so a
            # baseline without captured request headers cannot be reviewed.
            print("no request HEADERS frame captured; the client never issued its Responses request",
                  file=sys.stderr)
            return 6

        orders = [sample["hello"].extensions for sample in samples]
        ext_sets = {tuple(sorted(order)) for order in orders}
        if len(ext_sets) != 1:
            print(f"extension set changed between samples: {ext_sets}", file=sys.stderr)
            return 5
        raw_ja3, ja3_hash = ja3(hello)
        payload = {
            "client": "codex-cli",
            "version": args.version,
            "source": "tools/capture_codex_clienthello.py",
            "tls": {
                "server_name": hello.server_name,
                "legacy_version": hello.legacy_version,
                "cipher_suites": hello.cipher_suites,
                # The wire order is permuted per connection, so the baseline
                # records the set plus the sampled orders it observed.
                "extensions": sorted(next(iter(ext_sets))),
                "extension_order_samples": orders,
                "extension_order_randomized": len({tuple(order) for order in orders}) > 1,
                "supported_versions": hello.supported_versions,
                "supported_groups": hello.supported_groups,
                "point_formats": hello.point_formats,
                "signature_algorithms": hello.signature_algorithms,
                "alpn": hello.alpn,
                "key_share_groups": hello.key_share_groups,
                "key_share_lengths": hello.key_share_lengths,
                "psk_modes": hello.psk_modes,
                "compress_cert_algorithms": hello.compress_cert_algorithms,
                "grease_count": hello.grease,
                "ja3_raw": raw_ja3,
                "ja3_hash": ja3_hash,
                "ja3_hash_samples": [ja3(sample["hello"])[1] for sample in samples],
                "ja4": ja4(hello),
                "handshake_completed": hello.handshake_completed,
                "negotiated_alpn": first["captured"].get("negotiated_alpn", ""),
            },
            "http2": hello.http2,
            "headers_frame_samples": header_blocks,
            "client_run": first["run"],
        }
        if "error" in first["captured"]:
            payload["capture_error"] = first["captured"]["error"]
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        print(json.dumps({
            "ja3_hash": ja3_hash,
            "ja4": payload["tls"]["ja4"],
            "alpn": hello.alpn,
            "handshake_completed": hello.handshake_completed,
            "settings": [entry["id"] for entry in hello.http2.get("settings", [])],
            "extension_order_randomized": payload["tls"]["extension_order_randomized"],
            "samples": args.samples,
            "out": str(args.out),
        }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
