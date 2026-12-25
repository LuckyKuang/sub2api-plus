#!/usr/bin/env python3
"""Exercise the reviewed official Codex binary against a local Responses fixture.

Run only in the repository validation container. No OpenAI account, API key, or
real provider is used. --archive is a required read-only host-fetched release
archive; the container never downloads from GitHub. The complete independent
release size, archive SHA-256 and executable SHA-256 checks always remain active.

This proves the pinned binary's HTTP headers, request model, task JSONL, and
static credential-projection behavior for the controlled provider below. It
does not prove gateway identity-source selection or arbitrary direct-socket
absence. The external proxy trap observes only requests that honor proxy env.
"""

from __future__ import annotations

import argparse
import base64
from contextlib import contextmanager
import gzip
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
from typing import Any, Iterator
import urllib.request
import urllib.parse
import urllib.error

from validation_runtime import ValidationRuntimeError, require_in_validation


# Independent reviewed fixtures from the official rust-v0.180.0 release assets.
# Do not derive expected versions, digests, or wire values from production code.
VERSION = "0.180.0"
SOURCE_COMMIT = "cc8ab2ea5654c15673ca3095fee461c88429a0c3"
ARTIFACTS = {
    "arm64": {
        "name": "codex-aarch64-unknown-linux-musl.tar.gz",
        "entry": "codex-aarch64-unknown-linux-musl",
        "sha256": "4ed8e88d543f90fb5d695303f739f3ec50a515cf1d8cf04f6c24e3d5c9b7409c",
        "size": 128786008,
        "binary_sha256": "d18547f82cd1c96d6610efd397cf313a64da3803bc2ee037fe20002ff65d624e",
    },
    "amd64": {
        "name": "codex-x86_64-unknown-linux-musl.tar.gz",
        "entry": "codex-x86_64-unknown-linux-musl",
        "sha256": "5e71d014a798f154f0bf569f7b3b580b6506ddc3981fadbe8c7947c9bb8ea008",
        "size": 127284127,
        "binary_sha256": "046cfe6da4cb02263537141873d63f8a7b457062aabc4a47d99a08c37ccec51b",
    },
}
MODEL = "gpt-6.1-sol"
PROMPT = "Return exactly wire-ok. Do not run tools."
WORKSPACE_ID = "workspace-wire-fixture"
MAX_BODY = 8 << 20
EXPECTED_USAGE = {
    "input_tokens": 21, "cached_input_tokens": 7, "cache_write_input_tokens": 3,
    "output_tokens": 6, "reasoning_output_tokens": 2,
}
IDENTITIES = (
    {
        "case": "compiled-default",
        "user_agent": "codex_cli_rs/0.180.0 (Ubuntu 24.04; x86_64) xterm-256color",
        "originator": "codex_cli_rs",
        "version": "0.180.0",
    },
    {
        "case": "account-vscode-override",
        "user_agent": "codex_vscode/0.164.0 (Mac OS X 15.1.0; arm64) iTerm.app",
        "originator": "codex_vscode",
        "version": "0.164.0",
    },
    {
        "case": "global-tui-override",
        "user_agent": "codex-tui/0.163.0 (Ubuntu 22.04; x86_64) tmux/3.4",
        "originator": "codex-tui",
        "version": "0.163.0",
    },
)


class WireFailure(RuntimeError):
    """A safe diagnostic code that never contains raw credentials or content."""


def require(condition: bool, code: str) -> None:
    if not condition:
        raise WireFailure(code)


def encode_jwt(claims: dict[str, Any]) -> str:
    def part(value: dict[str, Any]) -> str:
        return base64.urlsafe_b64encode(json.dumps(value).encode()).rstrip(b"=").decode()

    return ".".join((part({"alg": "none", "typ": "JWT"}), part(claims), "synthetic-signature"))


def synthetic_tokens(plan: str) -> tuple[str, str]:
    auth_claims = {"chatgpt_account_id": WORKSPACE_ID, "chatgpt_plan_type": plan}
    access = encode_jwt({
        "sub": "wire-fixture-user", "exp": 4070908800,
        "https://api.openai.com/auth": auth_claims,
    })
    identity = encode_jwt({
        "sub": "wire-fixture-user", "exp": 4070908800,
        "email": "wire-fixture@example.invalid",
        "https://api.openai.com/auth": auth_claims,
    })
    return access, identity


ACCESS_TOKEN, ID_TOKEN = synthetic_tokens("plus")


class FixtureServer(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False

    def __init__(self, handler: type[BaseHTTPRequestHandler], *, reject: bool = False):
        self.records: list[dict[str, Any]] = []
        self.errors: list[str] = []
        self.reject = reject
        self.record_lock = threading.Lock()
        super().__init__(("127.0.0.1", 0), handler)

    def record(self, record: dict[str, Any]) -> None:
        with self.record_lock:
            self.records.append(record)


class QuietHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_: Any) -> None:
        pass

    def reply(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
        self.close_connection = True


class ProxyTrap(QuietHandler):
    def reject_proxy(self) -> None:
        # Record no headers: even fixture bearer values are unnecessary here.
        self.server.record({"method": self.command, "target": self.path})
        self.reply(502, b'{"error":"external-network-disabled-by-wire-fixture"}', "application/json")

    do_CONNECT = reject_proxy
    do_GET = reject_proxy
    do_POST = reject_proxy
    do_PUT = reject_proxy
    do_DELETE = reject_proxy
    do_HEAD = reject_proxy
    do_OPTIONS = reject_proxy
    do_PATCH = reject_proxy


ZERO_USAGE = {
    "input_tokens": 0, "cached_input_tokens": 0, "cache_write_input_tokens": 0,
    "output_tokens": 0, "reasoning_output_tokens": 0,
}
AGGREGATED_USAGE = {
    "input_tokens": 140, "cached_input_tokens": 28, "cache_write_input_tokens": 7,
    "output_tokens": 16, "reasoning_output_tokens": 5,
}


def usage_payload(usage: dict[str, int]) -> dict[str, Any]:
    return {
        "input_tokens": usage["input_tokens"],
        "input_tokens_details": {
            "cached_tokens": usage["cached_input_tokens"],
            "cache_write_tokens": usage["cache_write_input_tokens"],
        },
        "output_tokens": usage["output_tokens"],
        "output_tokens_details": {"reasoning_tokens": usage["reasoning_output_tokens"]},
        "total_tokens": usage["input_tokens"] + usage["output_tokens"],
    }


def sse_text_fixture(text: str = "wire-ok", usage: dict[str, int] | None = None) -> bytes:
    message = {
        "id": "msg_wire", "type": "message", "role": "assistant",
        "phase": "final_answer", "status": "completed",
        "content": [{"type": "output_text", "text": text, "annotations": []}],
    }
    response = {
        "id": "resp_wire", "object": "response", "created_at": 1,
        "model": MODEL, "status": "completed", "output": [message],
        "usage": usage_payload(usage or EXPECTED_USAGE),
    }
    events = [
        {"type": "response.created", "response": {"id": "resp_wire", "status": "in_progress"}},
        {"type": "response.output_item.added", "output_index": 0,
         "item": {**message, "status": "in_progress", "content": []}},
        {"type": "response.content_part.added", "item_id": "msg_wire", "output_index": 0,
         "content_index": 0, "part": {"type": "output_text", "text": "", "annotations": []}},
        {"type": "response.output_text.delta", "item_id": "msg_wire", "output_index": 0,
         "content_index": 0, "delta": text},
        {"type": "response.output_text.done", "item_id": "msg_wire", "output_index": 0,
         "content_index": 0, "text": text},
        {"type": "response.content_part.done", "item_id": "msg_wire", "output_index": 0,
         "content_index": 0, "part": message["content"][0]},
        {"type": "response.output_item.done", "output_index": 0, "item": message},
        {"type": "response.completed", "response": response},
    ]
    return "".join(
        "event: " + event["type"] + "\ndata: " + json.dumps(event) + "\n\n"
        for event in events
    ).encode() + b"data: [DONE]\n\n"


def sse_fixture() -> bytes:
    return sse_text_fixture()


def sse_tool_fixture(usage: dict[str, int]) -> bytes:
    item = {
        "id": "ctc_1", "type": "custom_tool_call", "call_id": "call_1",
        "name": "exec", "input": "text('ok')",
    }
    response = {
        "id": "resp_wire", "object": "response", "created_at": 1,
        "model": MODEL, "status": "completed", "output": [item],
        "usage": usage_payload(usage),
    }
    events = [
        {"type": "response.created", "response": {"id": "resp_wire", "status": "in_progress"}},
        {"type": "response.output_item.added", "output_index": 0,
         "item": {**item, "input": "", "status": "in_progress"}},
        {"type": "response.custom_tool_call_input.delta", "item_id": "ctc_1", "output_index": 0,
         "delta": "text('ok')"},
        {"type": "response.custom_tool_call_input.done", "item_id": "ctc_1", "output_index": 0,
         "input": "text('ok')"},
        {"type": "response.output_item.done", "output_index": 0, "item": item},
        {"type": "response.completed", "response": response},
    ]
    return "".join(
        "event: " + event["type"] + "\ndata: " + json.dumps(event) + "\n\n"
        for event in events
    ).encode() + b"data: [DONE]\n\n"


class ResponsesFixture(QuietHandler):
    def read_body(self) -> bytes:
        if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
            body = bytearray()
            while True:
                line = self.rfile.readline(128)
                size = int(line.split(b";", 1)[0].strip(), 16)
                require(size >= 0 and len(body) + size <= MAX_BODY, "fixture_request_size")
                if size == 0:
                    while self.rfile.readline(8192).strip():
                        pass
                    return bytes(body)
                data = self.rfile.read(size)
                require(len(data) == size and self.rfile.read(2) == b"\r\n", "fixture_request_chunk")
                body.extend(data)
        size = int(self.headers.get("Content-Length", "0"))
        require(0 <= size <= MAX_BODY, "fixture_request_size")
        body = self.rfile.read(size)
        require(len(body) == size, "fixture_request_truncated")
        return body

    def do_POST(self) -> None:
        record: dict[str, Any] = {
            "method": self.command, "path": self.path,
            "headers": list(self.headers.raw_items()),
        }
        try:
            body = self.read_body()
            encoding = self.headers.get("Content-Encoding", "").lower()
            if encoding == "gzip":
                body = gzip.decompress(body)
            else:
                require(encoding in {"", "identity"}, "fixture_unsupported_content_encoding")
            require(len(body) <= MAX_BODY, "fixture_request_size")
            record["body"] = json.loads(body)
        except (ValueError, OSError, WireFailure):
            self.server.errors.append("fixture_request_decode_failed")
            self.server.record(record)
            self.reply(400, b'{"error":"fixture_request_decode_failed"}', "application/json")
            return
        self.server.record(record)
        if self.path != "/backend-api/codex/responses":
            self.reply(404, b'{"error":"unexpected_endpoint"}', "application/json")
        elif self.server.reject:
            self.reply(401, json.dumps({"error": {
                "code": "token_expired", "type": "invalid_token",
                "message": "Synthetic fixture authentication rejection",
            }}).encode(), "application/json")
        else:
            self.reply(200, sse_text_fixture(usage=getattr(self.server, "usage", None)), "text/event-stream")

    def do_GET(self) -> None:
        self.server.record({"method": self.command, "path": self.path, "headers": []})
        self.reply(404, b'{"error":"unexpected_endpoint"}', "application/json")


@contextmanager
def serving(handler: type[BaseHTTPRequestHandler], *, reject: bool = False, usage: dict[str, int] | None = None) -> Iterator[FixtureServer]:
    server = FixtureServer(handler, reject=reject)
    server.usage = usage
    worker = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
    worker.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        worker.join(timeout=5)


def checked_artifact(archive: Path, root: Path) -> tuple[Path, dict[str, Any]]:
    arch = {"aarch64": "arm64", "arm64": "arm64", "x86_64": "amd64", "amd64": "amd64"}.get(platform.machine())
    require(platform.system() == "Linux" and arch in ARTIFACTS, "unsupported_validation_architecture")
    artifact = ARTIFACTS[arch]
    manifest = (Path(__file__).resolve().parents[1] / "backend/internal/codexcli/manifest.go").read_text()
    require(re.search(rf'const targetVersion = "{re.escape(VERSION)}"', manifest) is not None, "manifest_version_changed_review_required")
    for manifest_arch, expected in ARTIFACTS.items():
        block = re.search(r'"linux/' + manifest_arch + r'":\s*\{([^}]+)\}', manifest)
        require(block is not None, "manifest_artifact_missing")
        for key, value in expected.items():
            if key == "binary_sha256":
                continue
            require(str(value) in block.group(1), "manifest_artifact_changed_review_required")
        require(str(expected["binary_sha256"]) in block.group(1), "manifest_artifact_changed_review_required")
    require(archive.is_file() and archive.stat().st_size == artifact["size"], "release_archive_size_mismatch")
    digest = hashlib.sha256()
    with archive.open("rb") as source:
        while chunk := source.read(1 << 20):
            digest.update(chunk)
    require(digest.hexdigest() == artifact["sha256"], "release_archive_digest_mismatch")
    binary = root / "codex"
    with tarfile.open(archive, "r:gz") as source:
        entries = [entry for entry in source.getmembers() if entry.name == artifact["entry"]]
        require(len(entries) == 1 and entries[0].isfile(), "release_executable_entry_invalid")
        require(0 < entries[0].size <= 512 << 20, "release_executable_size_invalid")
        member = source.extractfile(entries[0])
        require(member is not None, "release_executable_missing")
        with member, binary.open("xb") as target:
            shutil.copyfileobj(member, target, 1 << 20)
        require(binary.stat().st_size == entries[0].size, "release_executable_truncated")
    binary_digest = hashlib.sha256()
    with binary.open("rb") as source:
        while chunk := source.read(1 << 20):
            binary_digest.update(chunk)
    require(binary_digest.hexdigest() == artifact["binary_sha256"], "release_executable_digest_mismatch")
    binary.chmod(0o700)
    return binary, artifact


def task_environment(home: Path, proxy_port: int, access_token: str, originator: str | None = None) -> dict[str, str]:
    (home / ".tmp").mkdir(mode=0o700)
    proxy = f"http://127.0.0.1:{proxy_port}"
    environment = {
        "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        "HOME": str(home), "CODEX_HOME": str(home), "TMPDIR": str(home / ".tmp"),
        "XDG_CONFIG_HOME": str(home / ".config"), "XDG_DATA_HOME": str(home / ".local/share"),
        "XDG_CACHE_HOME": str(home / ".cache"), "TERM": "dumb", "NO_COLOR": "1", "LANG": "C.UTF-8",
        "SUB2API_CODEX_ACCESS_TOKEN": access_token,
        "HTTP_PROXY": proxy, "HTTPS_PROXY": proxy, "ALL_PROXY": proxy,
        "NO_PROXY": "127.0.0.1,localhost",
        "http_proxy": proxy, "https_proxy": proxy, "all_proxy": proxy,
        "no_proxy": "127.0.0.1,localhost",
    }
    if originator is not None:
        environment["CODEX_INTERNAL_ORIGINATOR_OVERRIDE"] = originator
    return environment


def run_process(binary: Path, args: list[str], home: Path, work: Path, proxy_port: int, *, prompt: str = "", access_token: str = ACCESS_TOKEN, originator: str | None = None) -> subprocess.CompletedProcess[bytes]:
    process = subprocess.Popen(
        [str(binary), *args], cwd=work, env=task_environment(home, proxy_port, access_token, originator),
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        start_new_session=True,
    )
    try:
        stdout, stderr = process.communicate(prompt.encode(), timeout=90)
    except BaseException:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.communicate()
        raise
    require(len(stdout) <= 8 << 20 and len(stderr) <= 1 << 20, "cli_output_limit_exceeded")
    return subprocess.CompletedProcess(process.args, process.returncode, stdout, stderr)


def managed_config(identity: dict[str, str], fixture_port: int, *, reasoning_effort: str = "low", trusted_project: Path | None = None) -> str:
    headers = {
        "User-Agent": identity["user_agent"], "Originator": identity["originator"],
        "Version": identity["version"], "Chatgpt-Account-Id": WORKSPACE_ID,
    }
    lines = [
        'model_provider = "sub2api_managed_codex"',
        # A different default proves --model reaches the actual upstream body.
        'model = "gpt-6-sol"',
        'model_reasoning_effort = ' + json.dumps(reasoning_effort),
        # protocol/src/openai_models.rs resolves this sentinel to no paid tier,
        # even when a model catalog advertises a tier default.
        'service_tier = "default"',
        'sandbox_mode = "danger-full-access"', 'approval_policy = "never"',
        'cli_auth_credentials_store = "file"', 'check_for_update_on_startup = false',
        'web_search = "disabled"',
        '[analytics]', 'enabled = false', '[feedback]', 'enabled = false',
        '[otel]', 'exporter = "none"', 'trace_exporter = "none"',
        'metrics_exporter = "none"', 'log_user_prompt = false',
        '[features]', 'plugins = false', 'remote_plugin = false', 'plugin_sharing = false',
        'apps = false', 'tool_suggest = false', 'recommended_plugins = false',
        'statsig_gates = false',
        '[cloud.skills]', 'enabled = false',
        '[model_providers.sub2api_managed_codex]',
        'name = "Sub2API managed Codex"',
        f'base_url = "http://127.0.0.1:{fixture_port}/backend-api/codex"',
        'wire_api = "responses"', 'env_key = "SUB2API_CODEX_ACCESS_TOKEN"',
        'requires_openai_auth = false', 'supports_websockets = false',
        'request_max_retries = 0', 'stream_max_retries = 0', 'stream_idle_timeout_ms = 5000',
        'http_headers = { ' + ", ".join(json.dumps(name) + " = " + json.dumps(value) for name, value in headers.items()) + ' }',
    ]
    if trusted_project is not None:
        lines.extend(['[projects.' + json.dumps(str(trusted_project)) + ']', 'trust_level = "trusted"'])
    return "\n".join(lines) + "\n"


def parse_events(output: bytes) -> list[dict[str, Any]]:
    events = []
    try:
        for line in output.splitlines():
            if line.strip():
                event = json.loads(line)
                require(isinstance(event, dict) and isinstance(event.get("type"), str), "cli_invalid_jsonl_event")
                events.append(event)
    except (ValueError, UnicodeError) as exc:
        raise WireFailure("cli_invalid_jsonl") from exc
    return events


def single_header(record: dict[str, Any], name: str, expected: str) -> None:
    values = [value for key, value in record["headers"] if key.lower() == name.lower()]
    require(len(values) == 1 and values[0] == expected, "wire_header_mismatch_" + name.lower())


def safe_proxy_records(records: list[dict[str, Any]]) -> list[dict[str, str]]:
    safe = []
    for record in records:
        method, target = record["method"], record["target"]
        parsed = urllib.parse.urlsplit("//" + target if method == "CONNECT" else target)
        safe.append({"method": method, "host": parsed.hostname or "", "path": parsed.path[:512]})
    return safe


def body_identity_declarations(body: dict[str, Any], identity: dict[str, str]) -> list[str]:
    expected = {
        "user-agent": identity["user_agent"], "originator": identity["originator"],
        "version": identity["version"], "client-version": identity["version"],
    }
    declarations = []
    # 0.180 mirrors the thread originator into client_metadata; the managed
    # task must always declare it and it must equal the trusted Originator header.
    metadata = body.get("client_metadata", {})
    require(isinstance(metadata, dict) and metadata.get("originator") == identity["originator"],
            "wire_body_originator_missing_or_mismatch")
    declarations.append("client_metadata.originator")
    # Do not mistake arbitrary tool JSON schemas or user text for declarations.
    for scope, fields in (("body", body), ("client_metadata", metadata)):
        if not isinstance(fields, dict):
            continue
        for key, value in fields.items():
            normalized = key.lower().replace("_", "-")
            if normalized in expected and value is not None:
                require(value == expected[normalized], "wire_body_identity_mismatch_" + normalized)
                if scope + "." + key not in declarations:
                    declarations.append(scope + "." + key)
    return sorted(declarations)


def assert_reviewed_task_tools(body: dict[str, Any], label: str) -> dict[str, Any]:
    # Independent fixed-version contract: rust-v0.180.0 models-manager/models.json
    # marks gpt-6.1-sol use_responses_lite=true. core/src/client.rs puts tool
    # declarations in a developer additional_tools input item; codex-api/common.rs
    # omits the root tools field. protocol/src/models.rs defines the item schema.
    items = [item for item in body["input"] if isinstance(item, dict) and item.get("type") == "additional_tools"]
    shape = {
        "root_tools_present": "tools" in body,
        "root_tools_type": type(body.get("tools")).__name__,
        "input_item_types": [item.get("type", "missing") for item in body["input"] if isinstance(item, dict)],
        "additional_tools_items": len(items),
        "additional_tools_shapes": [{"keys": sorted(item), "tools_type": type(item.get("tools")).__name__,
                                      "tool_count": len(item["tools"]) if isinstance(item.get("tools"), list) else None}
                                     for item in items],
    }
    valid = "tools" not in body and len(items) == 1
    if valid:
        declarations = items[0].get("tools")
        valid = items[0].get("role") == "developer" and isinstance(declarations, list) and bool(declarations)
        if valid:
            # tool_spec.rs defines these wire variants. Web search is disabled
            # by this fixture; function/custom specs are grouped into namespaces.
            valid = all(isinstance(tool, dict) and tool.get("type") in {"namespace", "tool_search"}
                        for tool in declarations)
            for tool in declarations:
                if not valid:
                    break
                if tool["type"] == "namespace":
                    nested = tool.get("tools")
                    valid = isinstance(tool.get("name"), str) and bool(tool["name"])
                    valid = valid and isinstance(nested, list) and bool(nested)
                    valid = valid and all(isinstance(entry, dict) and entry.get("type") in {"function", "custom"}
                                          and isinstance(entry.get("name"), str) and bool(entry["name"])
                                          for entry in nested)
    if not valid:
        print(json.dumps({"case": label, "safe_task_tool_shape": shape}), file=sys.stderr)
        raise WireFailure(label + ":reviewed_additional_tools_contract_mismatch")
    return shape


def run_case(binary: Path, root: Path, proxy: FixtureServer, identity: dict[str, str], *, reject: bool = False, plan: str = "plus", execution_auth_mode: str = "apikey-projection", zero_usage: bool = False) -> dict[str, Any]:
    expected_effort = "high" if plan == "business" else "low"
    label = identity["case"] + ("-" + plan if plan != "plus" else "") + ("-401" if reject else "") + ("-zero" if zero_usage else "")
    case_root = root / label
    ancestor = case_root / "trusted-git-ancestor" if plan == "business" else None
    home = case_root / "home"
    work = ancestor / "private-task" / "workspace" if ancestor is not None else case_root / "workspace"
    home.mkdir(mode=0o700, parents=True)
    work.mkdir(mode=0o700, parents=True)
    ancestor_config: Path | None = None
    ancestor_config_bytes: bytes | None = None
    if ancestor is not None:
        initialized = subprocess.run(
            ["git", "init", "--quiet", str(ancestor)],
            env={"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
                 "HOME": str(home), "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull},
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15, check=False,
        )
        require(initialized.returncode == 0 and (ancestor / ".git" / "HEAD").is_file(), label + ":ancestor_git_fixture_failed")
        project_directory = ancestor / ".codex"
        project_directory.mkdir(mode=0o700)
        ancestor_config = project_directory / "config.toml"
        # rust-v0.180.0 codex-rs/config/src/loader/mod.rs: project layers override
        # HOME config, and default marker discovery accepts .git with HEAD.
        # Use valid, project-allowed fields: the differing saved effort proves
        # exclusion independently from the auxiliary-request proxy trap.
        ancestor_config_bytes = (
            'model_reasoning_effort = "low"\ncli_auth_credentials_store = "keyring"\n'
            '[features]\nplugins = true\nremote_plugin = true\nplugin_sharing = true\n'
            'apps = true\ntool_suggest = true\nrecommended_plugins = true\n'
            '[cloud.skills]\nenabled = true\n'
        ).encode()
        ancestor_config.write_bytes(ancestor_config_bytes)
        ancestor_config.chmod(0o600)
    access_token, id_token = synthetic_tokens(plan)
    canonical_auth_bytes = (json.dumps({
        "auth_mode": "chatgpt", "OPENAI_API_KEY": None,
        "tokens": {"access_token": access_token, "id_token": id_token,
                   "refresh_token": "synthetic-refresh-must-never-be-used", "account_id": WORKSPACE_ID},
    }) + "\n").encode()
    canonical_home = case_root / "account"
    canonical_home.mkdir(mode=0o700)
    canonical_file = canonical_home / "auth.json"
    canonical_file.write_bytes(canonical_auth_bytes)
    canonical_file.chmod(0o600)
    auth_bytes = canonical_auth_bytes
    if execution_auth_mode == "apikey-projection":
        auth_bytes = (json.dumps({"auth_mode": "apikey", "OPENAI_API_KEY": access_token}) + "\n").encode()
    auth_file = home / "auth.json"
    auth_file.write_bytes(auth_bytes)
    auth_file.chmod(0o600)
    proxy_count = len(proxy.records)
    with serving(ResponsesFixture, reject=reject, usage=ZERO_USAGE if zero_usage else None) as fixture:
        config = home / "config.toml"
        config.write_text(managed_config(identity, fixture.server_port, reasoning_effort=expected_effort, trusted_project=ancestor))
        config.chmod(0o600)
        # Exact loader/mod.rs discover_project_root returns None for [], so
        # find_project_root falls back to this fresh private cwd. The CLI flag
        # has precedence over HOME and excludes trusted ancestor project files.
        process = run_process(
            binary, ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "-c", "project_root_markers=[]", "--model", MODEL, "-"],
            home, work, proxy.server_port, prompt=PROMPT, access_token=access_token, originator=identity["originator"],
        )
        require(auth_file.read_bytes() == auth_bytes, label + ":auth_snapshot_modified")
        require(canonical_file.read_bytes() == canonical_auth_bytes, label + ":canonical_oauth_snapshot_modified")
        if ancestor_config is not None:
            require(ancestor_config.read_bytes() == ancestor_config_bytes, label + ":ancestor_config_fixture_modified")
        require(not fixture.errors, label + ":fixture_decode_failed")
        if len(proxy.records) != proxy_count:
            print(json.dumps({"case": label, "proxy_observed_requests": safe_proxy_records(proxy.records[proxy_count:])}), file=sys.stderr)
            raise WireFailure(label + ":external_proxy_attempt")
        if len(fixture.records) != 1:
            diagnostic = process.stderr.decode("utf-8", errors="replace")
            for value in (access_token, id_token, "synthetic-refresh-must-never-be-used", PROMPT, str(root)):
                diagnostic = diagnostic.replace(value, "[fixture-redacted]")
            diagnostic = re.sub(r"[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]+", "[fixture-token]", diagnostic)
            print(json.dumps({"case": label, "cli_exit_code": process.returncode,
                              "fixture_request_count": len(fixture.records),
                              "sanitized_fixture_stderr": diagnostic[:2400]}), file=sys.stderr)
            raise WireFailure(label + ":unexpected_request_count_" + str(len(fixture.records)))
        record = fixture.records[0]
        require(record["method"] == "POST" and record["path"] == "/backend-api/codex/responses", label + ":unexpected_endpoint")
        for name, value in (
            ("User-Agent", identity["user_agent"]), ("Originator", identity["originator"]),
            ("Version", identity["version"]), ("Chatgpt-Account-Id", WORKSPACE_ID),
            ("Authorization", "Bearer " + access_token),
        ):
            single_header(record, name, value)
        body = record.get("body")
        require(isinstance(body, dict), label + ":missing_request_body")
        require(body.get("model") == MODEL, label + ":final_wire_model_mismatch")
        require(body.get("service_tier") is None, label + ":standard_task_requested_paid_service_tier")
        # Both levels are advertised for this fixed model in the reviewed
        # models-manager/models.json. The saved root account setting must reach
        # the actual wire; no command-line effort override is supplied.
        require(isinstance(body.get("reasoning"), dict)
                and body["reasoning"].get("effort") == expected_effort,
                label + ":saved_account_reasoning_effort_mismatch")
        require(body.get("stream") is True and body.get("store") is False, label + ":unexpected_responses_flags")
        require(isinstance(body.get("input"), list) and PROMPT in json.dumps(body["input"]), label + ":task_prompt_missing")
        tool_shape = assert_reviewed_task_tools(body, label)
        single_header(record, "X-OpenAI-Internal-Codex-Responses-Lite", "true")
        declarations = body_identity_declarations(body, identity)
        events = parse_events(process.stdout)
        event_types = [event["type"] for event in events]
        require("thread.started" in event_types and "turn.started" in event_types, label + ":task_start_events_missing")
        if reject:
            require(process.returncode != 0, label + ":unexpected_success")
            require(any(kind in event_types for kind in ("turn.failed", "error")), label + ":task_failure_event_missing")
            require("turn.completed" not in event_types, label + ":rejected_task_completed")
            usage: dict[str, Any] | None = None
        else:
            require(process.returncode == 0, label + ":cli_exit_" + str(process.returncode))
            completed = [event for event in events if event["type"] == "turn.completed"]
            require(len(completed) == 1, label + ":completion_event_missing_or_duplicate")
            usage = completed[0].get("usage")
            require(isinstance(usage, dict), label + ":task_usage_missing")
            expected_usage = ZERO_USAGE if zero_usage else EXPECTED_USAGE
            for name, value in expected_usage.items():
                require(usage.get(name) == value, label + ":task_usage_mismatch_" + name)
            require(event_types.count("turn.completed") == 1, label + ":duplicate_turn_completed")
            require(event_types[-1] == "turn.completed", label + ":goal_continuation_not_ephemeral")
            final_messages = [event.get("item", {}) for event in events
                              if event["type"] == "item.completed" and event.get("item", {}).get("type") == "agent_message"]
            require(bool(final_messages) and final_messages[-1].get("text") == "wire-ok", label + ":task_final_message_mismatch")
        return {
            "case": label, "request_count": len(fixture.records), "exit_code": process.returncode,
            "user_agent": identity["user_agent"], "originator": identity["originator"], "version": identity["version"],
            "trusted_headers_single_and_exact": True, "synthetic_dotted_bearer_exact": True,
            "final_wire_model": body["model"], "body_identity_declarations": declarations,
            "wire_reasoning_effort": body["reasoning"]["effort"],
            "wire_service_tier": body.get("service_tier"),
            "task_tool_shape": tool_shape,
            "jsonl_event_types": event_types, "task_usage": usage,
            "auth_snapshot_unchanged": True, "proxy_observed_external_attempts": 0,
            "canonical_oauth_plan": plan, "execution_auth_mode": execution_auth_mode,
            "account_config_reasoning_effort": expected_effort,
            "project_root_markers_override": [],
            "trusted_ancestor_project_config_excluded": True if ancestor is not None else None,
            "canonical_oauth_snapshot_unchanged": True,
        }


def run_aggregation_case(binary: Path, root: Path, proxy: FixtureServer, identity: dict[str, str]) -> dict[str, Any]:
    """Two sampling steps in one managed ephemeral turn; the CLI aggregates the
    five usage counters by positive deltas and emits exactly one completion."""
    label = identity["case"] + "-aggregated"
    case_root = root / label
    home, work = case_root / "home", case_root / "workspace"
    home.mkdir(mode=0o700, parents=True)
    work.mkdir(mode=0o700, parents=True)
    auth_file = home / "auth.json"
    auth_bytes = (json.dumps({"auth_mode": "apikey", "OPENAI_API_KEY": ACCESS_TOKEN}) + "\n").encode()
    auth_file.write_bytes(auth_bytes)
    auth_file.chmod(0o600)
    proxy_count = len(proxy.records)

    class SequencedResponses(QuietHandler):
        def read_body(self) -> bytes:
            if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
                body = bytearray()
                while True:
                    size = int(self.rfile.readline(128).split(b";", 1)[0].strip(), 16)
                    require(0 <= size and len(body) + size <= MAX_BODY, "fixture_request_size")
                    if size == 0:
                        while self.rfile.readline(8192).strip():
                            pass
                        return bytes(body)
                    data = self.rfile.read(size)
                    require(len(data) == size and self.rfile.read(2) == b"\r\n", "fixture_request_chunk")
                    body.extend(data)
            size = int(self.headers.get("Content-Length", "0"))
            require(0 <= size <= MAX_BODY, "fixture_request_size")
            body = self.rfile.read(size)
            require(len(body) == size, "fixture_request_truncated")
            return body

        def do_POST(self) -> None:
            record: dict[str, Any] = {"method": self.command, "path": self.path,
                                      "headers": list(self.headers.raw_items())}
            body = self.read_body()
            encoding = self.headers.get("Content-Encoding", "").lower()
            if encoding == "gzip":
                body = gzip.decompress(body)
            else:
                require(encoding in {"", "identity"}, "fixture_unsupported_content_encoding")
            record["body"] = json.loads(body)
            self.server.record(record)
            index = len(self.server.records) - 1
            if index == 0:
                self.reply(200, sse_tool_fixture({
                    "input_tokens": 100, "cached_input_tokens": 20, "cache_write_input_tokens": 5,
                    "output_tokens": 10, "reasoning_output_tokens": 3,
                }), "text/event-stream")
            elif index == 1:
                self.reply(200, sse_text_fixture("wire-ok", {
                    "input_tokens": 40, "cached_input_tokens": 8, "cache_write_input_tokens": 2,
                    "output_tokens": 6, "reasoning_output_tokens": 2,
                }), "text/event-stream")
            else:
                self.reply(500, b'{"error":"unexpected_extra_turn"}', "application/json")

    with serving(SequencedResponses) as fixture:
        config = home / "config.toml"
        config.write_text(managed_config(identity, fixture.server_port, reasoning_effort="low"))
        config.chmod(0o600)
        process = run_process(
            binary,
            ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "-c", "project_root_markers=[]", "--model", MODEL, "-"],
            home, work, proxy.server_port, prompt=PROMPT, access_token=ACCESS_TOKEN, originator=identity["originator"],
        )
        require(auth_file.read_bytes() == auth_bytes, label + ":auth_snapshot_modified")
        require(not fixture.errors, label + ":fixture_decode_failed")
        require(len(proxy.records) == proxy_count, label + ":external_proxy_attempt")
        require(len(fixture.records) == 2, label + ":unexpected_request_count_" + str(len(fixture.records)))
        require(process.returncode == 0, label + ":cli_exit_" + str(process.returncode))
        first_body = fixture.records[0]["body"]
        body_identity_declarations(first_body, identity)
        events = parse_events(process.stdout)
        event_types = [event["type"] for event in events]
        completed = [event for event in events if event["type"] == "turn.completed"]
        require(len(completed) == 1 and event_types[-1] == "turn.completed", label + ":single_completion_mismatch")
        require(event_types.count("turn.started") == 1, label + ":goal_continuation_not_ephemeral")
        usage = completed[0].get("usage")
        require(isinstance(usage, dict), label + ":task_usage_missing")
        for name, value in AGGREGATED_USAGE.items():
            require(usage.get(name) == value, label + ":task_usage_mismatch_" + name)
        final_messages = [event.get("item", {}) for event in events
                          if event["type"] == "item.completed" and event.get("item", {}).get("type") == "agent_message"]
        require(bool(final_messages) and final_messages[-1].get("text") == "wire-ok", label + ":task_final_message_mismatch")
        return {"case": label, "request_count": 2, "exit_code": process.returncode,
                "task_usage": usage, "expected_aggregated_usage": AGGREGATED_USAGE,
                "jsonl_event_types": event_types, "single_turn_completed": True,
                "goal_continuation": False, "ephemeral": True,
                "body_identity_declarations": body_identity_declarations(first_body, identity)}


def run_transparent_bridge_case(binary: Path, root: Path) -> dict[str, Any]:
    """Independent exact-release proof; no agent loop or actual OAuth is used."""
    nonce = "bridge_fixture_0123456789abcdef"
    wire_body = b'{"service_tier":"priority","model":"fixture-model","input":[{"role":"user","content":"unchanged"}],"tools":[{"type":"function","name":"caller_tool","parameters":{}}],"future":{"keep":true}}'
    wire_response = b'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_bridge","status":"completed","future":true}}\n\n'
    captured: list[dict[str, Any]] = []

    class BridgeUpstream(QuietHandler):
        def do_POST(self) -> None:
            captured.append({"path": self.path, "authorization_ok": self.headers.get("Authorization") == "Bearer " + nonce,
                             "identity": self.headers.get("User-Agent"), "originator": self.headers.get("Originator"),
                             "version": self.headers.get("Version"), "body": self.rfile.read(int(self.headers["Content-Length"]))})
            self.reply(401 if self.server.reject else 200, wire_response, "text/event-stream")

    directory = root / "transparent-bridge"
    directory.mkdir(mode=0o700)
    info = directory / "server.json"
    with serving(BridgeUpstream) as target:
        process = subprocess.Popen([str(binary), "responses-api-proxy", "--server-info", str(info),
                                    "--upstream-url", f"http://127.0.0.1:{target.server_port}/trusted-owner"],
                                   cwd=directory, env={"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": str(directory),
                                                      "CODEX_HOME": str(directory), "NO_PROXY": "*", "no_proxy": "*"},
                                   stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   start_new_session=True)
        try:
            process.stdin.write((nonce + "\n").encode())
            process.stdin.close()
            deadline = time.monotonic() + 10
            while not info.exists() and process.poll() is None and time.monotonic() < deadline:
                time.sleep(0.01)
            require(info.exists() and process.poll() is None, "transparent_bridge_startup_failed")
            status = json.loads(info.read_text())
            require(status["pid"] == process.pid and 0 < status["port"] < 65536, "transparent_bridge_invalid_startup")
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            for identity in IDENTITIES:
                request = urllib.request.Request(f'http://127.0.0.1:{status["port"]}/v1/responses', wire_body,
                                                 {"User-Agent": identity["user_agent"], "Originator": identity["originator"],
                                                  "Version": identity["version"], "Authorization": "Bearer not-provider-secret"}, method="POST")
                with opener.open(request, timeout=10) as response:
                    require(response.status == 200 and response.read() == wire_response, "transparent_bridge_response_changed")
                got = captured[-1]
                require(got == {"path": "/trusted-owner", "authorization_ok": True, "identity": identity["user_agent"],
                                "originator": identity["originator"], "version": identity["version"], "body": wire_body},
                        "transparent_bridge_request_changed")
            target.reject = True
            before = len(captured)
            try:
                opener.open(request, timeout=10)
                raise WireFailure("transparent_bridge_401_lost")
            except urllib.error.HTTPError as error:
                require(error.code == 401 and error.read() == wire_response, "transparent_bridge_401_changed")
            require(len(captured) == before + 1, "transparent_bridge_replayed_401")
            before = len(captured)
            try:
                opener.open(f'http://127.0.0.1:{status["port"]}/v1/responses', timeout=10)
                raise WireFailure("transparent_bridge_get_allowed")
            except urllib.error.HTTPError as error:
                require(error.code == 403, "transparent_bridge_get_not_forbidden")
            require(len(captured) == before, "transparent_bridge_forwarded_forbidden_request")
            return {"mode": "official-transparent-responses-http", "identities": len(IDENTITIES), "body_unchanged": True, "priority_preserved": True,
                    "sse_unchanged": True, "terminal_401_no_replay": True, "non_post_forbidden": True}
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)


def run_go_transparent_bridge(binary: Path) -> None:
    environment = os.environ.copy()
    environment["SUB2API_CODEX_BRIDGE_BINARY"] = str(binary.resolve())
    repository = Path(__file__).resolve().parents[1]
    for package, test, failure, timeout in (
        ("./internal/codexcli", "TestCodexBridgeOfficialBinaryWire", "official_go_bridge_wire_failed", 180),
        ("./internal/service", "TestCodexSafetyBufferingOfficialCLIWire", "official_downstream_safety_buffering_wire_failed", 600),
        ("./internal/service", "TestCodexSafetyBufferingOfficialCLIInteractive", "official_interactive_safety_buffering_failed", 600),
        ("./internal/service", "TestOpenAIErrorMessagesOfficialCLI", "official_error_messages_failed", 600),
    ):
        result = subprocess.run(["go", "test", "-C", str(repository / "backend"), "-tags=unit", package,
                                 "-run", f"^{test}$", "-count=1", "-v"],
                                env=environment, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
        output = result.stdout.decode("utf-8", errors="replace")
        # A real binary must be exercised. A missing fixture, skipped case or
        # build failure cannot silently reduce this gate to proxy-only checks.
        require(result.returncode == 0 and f"--- PASS: {test}" in output
                and "--- SKIP:" not in output, failure)
        if test == "TestCodexSafetyBufferingOfficialCLIWire":
            require(all(
                f"--- PASS: {test}/{prefix}{account}/cli=true " in output
                for prefix in ("", "ws/") for account in ("oauth", "apikey")
            ), "official_downstream_safety_buffering_matrix_incomplete")
        if test == "TestOpenAIErrorMessagesOfficialCLI":
            require(all(
                f"--- PASS: {test}/{prefix}{account}/cli={cli}/{code} " in output
                for prefix in ("", "http-rejection/")
                for account in ("oauth", "apikey") for cli in ("false", "true")
                for code in ("upstream_response_interrupted", "upstream_unavailable", "session_account_lost")
            ), "official_error_messages_matrix_incomplete")
            require(all(
                f"--- PASS: {test}/ws-http/{account}/cli={cli} " in output
                for account in ("oauth", "apikey") for cli in ("false", "true")
            ), "official_error_messages_ws_http_matrix_incomplete")
        if test == "TestCodexSafetyBufferingOfficialCLIInteractive":
            require(all(
                f"--- PASS: {test}/{account}/cli={cli}/suppressed={suppressed} " in output
                for account in ("oauth", "apikey") for cli in ("false", "true")
                for suppressed in ("false", "true")
            ), "official_interactive_safety_buffering_matrix_incomplete")


def main() -> int:
    require_in_validation(tool="Official Codex CLI wire regression")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True, help="host-fetched read-only release archive; exact size and SHA-256 are mandatory")
    parser.add_argument("--execution-auth-mode", choices=("chatgpt", "apikey-projection"), default="apikey-projection",
                        help="default: static execution projection; chatgpt is a diagnostic mode expected to expose uncontrolled native bootstrap; the canonical OAuth fixture stays outside CODEX_HOME")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="sub2api-codex-wire-") as temporary:
        root = Path(temporary)
        binary, artifact = checked_artifact(args.archive, root)
        with serving(ProxyTrap) as proxy:
            version_home, version_work = root / "version-home", root / "version-work"
            version_home.mkdir(mode=0o700)
            version_work.mkdir(mode=0o700)
            process = run_process(binary, ["--version"], version_home, version_work, proxy.server_port)
            require(process.returncode == 0 and process.stdout.strip() == f"codex-cli {VERSION}".encode(), "official_binary_version_mismatch")
            require(not proxy.records, "version_probe_external_proxy_attempt")
            bridge_case = run_transparent_bridge_case(binary, root)
            run_go_transparent_bridge(binary)
            bridge_case["gateway_nonce_relay_wire"] = True
            cases = [run_case(binary, root, proxy, identity, execution_auth_mode=args.execution_auth_mode) for identity in IDENTITIES]
            cases.append(run_case(binary, root, proxy, IDENTITIES[0], reject=True, execution_auth_mode=args.execution_auth_mode))
            cases.append(run_case(binary, root, proxy, IDENTITIES[0], plan="business", execution_auth_mode=args.execution_auth_mode))
            cases.append(run_case(binary, root, proxy, IDENTITIES[0], plan="enterprise", reject=True, execution_auth_mode=args.execution_auth_mode))
            cases.append(run_case(binary, root, proxy, IDENTITIES[0], zero_usage=True, execution_auth_mode=args.execution_auth_mode))
            aggregated_case = run_aggregation_case(binary, root, proxy, IDENTITIES[0])
            require(not proxy.records, "external_proxy_attempt")
        print(json.dumps({
            "result": "passed", "official_version": VERSION, "official_source_commit": SOURCE_COMMIT,
            "release_asset": artifact["name"], "release_sha256": artifact["sha256"],
            "release_size": artifact["size"], "cases": cases, "aggregated_usage": aggregated_case,
            "transparent_bridge": bridge_case,
            "scope": {
                "provider": "sub2api_managed_codex", "mode": "exec-task-jsonl-over-http-responses",
                "native_oauth_refresh": False, "automatic_task_replay": False,
                "execution_auth_mode": args.execution_auth_mode,
                "canonical_snapshot_fixture": "outside CODEX_HOME; production may retain the canonical grant only in its database",
                "disabled": ["startup-update", "analytics", "feedback", "web-search", "otel-export",
                             "plugins", "remote-plugin", "plugin-sharing", "apps", "tool-suggest",
                             "recommended-plugins", "statsig-gates", "cloud-skills"],
                "fresh_state_without_configured": ["MCP-servers", "plugins", "hooks"],
                "proxy_trap_limit": "observes proxy-aware requests only; does not prove absence of arbitrary direct sockets",
                "identity_priority_limit": "supplied snapshots only; gateway source selection requires its independent Go regressions",
                "provider_limit": "local protocol fixture; no real provider entitlement, live model, or service acceptance is established",
            },
        }, sort_keys=True))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (WireFailure, ValidationRuntimeError) as error:
        print(json.dumps({"result": "failed", "code": str(error)}), file=sys.stderr)
        raise SystemExit(1)
    except (OSError, ValueError, tarfile.TarError, subprocess.TimeoutExpired) as error:
        # Never expose raw subprocess stderr, provider content, or bearer values.
        print(json.dumps({"result": "failed", "code": "harness_exception_" + type(error).__name__}), file=sys.stderr)
        raise SystemExit(1)
