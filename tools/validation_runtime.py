"""Platform-strict validation runtime for push-cli local validation.

Host processes may probe the selected container runtime, build or inspect the
validation image, and launch an in-container command. Check matrices must not
run on the host.
"""

from __future__ import annotations

import hashlib
from contextlib import contextmanager
import json
import os
import platform
import posixpath
import re
import shlex
import shutil
import stat
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit
from typing import Callable, Sequence


IN_VALIDATION_ENV = "SUB2API_IN_VALIDATION"
VALIDATION_LABEL_KEY = "sub2api-validation"
# Disposable PostgreSQL/Redis fixtures live outside the one-shot container, so a
# killed launcher leaves them behind with no owner process. They carry their own
# label: reusing VALIDATION_LABEL_KEY would make the active-run guard below defer
# cleanup forever after a single crash.
FIXTURE_LABEL_KEY = "sub2api-validation-fixture"
PROXY_ENV_NAMES = (
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "no_proxy",
)
# Variables carrying a proxy endpoint. NO_PROXY holds a bypass list, not an
# endpoint, so it is always forwarded.
PROXY_ENDPOINT_ENV_NAMES = ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy")
LOOPBACK_PROXY_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})
VALIDATION_SCOPE_ENV = "VALIDATION_SCOPE"
SOURCE_GIT_ROOT_ENV = "SUB2API_VALIDATION_SOURCE_GIT_ROOT"
WSL_CHECKOUT_ENV = "SUB2API_VALIDATION_WSL_CHECKOUT"
SOURCE_GIT_SETTINGS = {
    "core.autocrlf": ("SUB2API_VALIDATION_SOURCE_AUTOCRLF", "false"),
    "core.eol": ("SUB2API_VALIDATION_SOURCE_EOL", "native"),
}
INTEGRATION_ENV_NAMES = (
    "SUB2API_TEST_POSTGRES_DSN",
    "SUB2API_TEST_REDIS_ADDR",
    "SUB2API_TEST_REDIS_PASSWORD",
    "SUB2API_TEST_REDIS_USERNAME",
    "SUB2API_TEST_REDIS_DB",
    "PROMPT_AUDIT_TEST_POSTGRES_DSN",
    "PROMPT_AUDIT_TEST_REDIS_ADDR",
    "PROMPT_AUDIT_TEST_REDIS_DB",
)
HOST_CHECKED_REMOTE_TAG_ENV = "SUB2API_HOST_CHECKED_REMOTE_TAG"
VALIDATION_MARKER = Path("/etc/sub2api-validation")
IMAGE_NAME = "sub2api-validation"
DOCKERFILE_RELATIVE = Path("deploy/Dockerfile.validation")
CONTAINER_HOME = "/tmp/sub2api-home"
VALIDATION_GIT_NAME = "sub2api-validation"
VALIDATION_GIT_EMAIL = "validation@sub2api.local"
NODE_VERSION = "24.22.2"
CACHE_LAYOUT_VERSION = "3"
GO_VERSION_RE = re.compile(r"^go\s+(\d+\.\d+(?:\.\d+)?)\s*$", re.MULTILINE)
VALIDATION_GENERATION_RE = re.compile(r"^[0-9a-f]{16}$")
LEGACY_CACHE_DIRECTORIES = frozenset({"go", "pnpm", "frontend-node-modules", "frontend-react-node-modules"})
WSL_DEBIAN_UBUNTU_RE = re.compile(r"^(debian|ubuntu)(?:-[\w.]+)?$", re.IGNORECASE)
Capture = Callable[..., str]
OptionalCapture = Callable[..., tuple[bool, str]]
ProbeDocker = Callable[..., tuple[bool, str]]


class ValidationRuntimeError(RuntimeError):
    """A hard failure that must stop validation."""


def home_directory() -> Path:
    try:
        return Path.home()
    except RuntimeError:
        return Path(CONTAINER_HOME)


@dataclass(frozen=True)
class Runtime:
    name: str
    prefix: tuple[str, ...] = ()
    compose_root: str | None = None
    docker_context: str | None = None


def display(command: Sequence[str]) -> str:
    return shlex.join(str(item) for item in command)


def in_validation_container() -> bool:
    return (
        os.environ.get(IN_VALIDATION_ENV) == "1"
        and VALIDATION_MARKER.is_file()
    )


def host_os_forbids_in_validation(system_name: str | None = None) -> bool:
    return (system_name or platform.system()) in {"Darwin", "Windows"}


def normalize_wsl_checkout(value: str | None, *, required: bool = True) -> str | None:
    cleaned = (value or "").strip()
    if not cleaned:
        if required:
            raise ValidationRuntimeError(
                f"Windows validation requires {WSL_CHECKOUT_ENV} or --wsl-checkout "
                "to name an independent checkout on the WSL2 Linux filesystem"
            )
        return None
    if (not posixpath.isabs(cleaned) or posixpath.normpath(cleaned) == "/"
            or any(character in cleaned for character in "\r\n\0")):
        raise ValidationRuntimeError("WSL checkout must be an absolute Linux filesystem path")
    normalized = posixpath.normpath(cleaned)
    if normalized == "/mnt" or normalized.startswith("/mnt/"):
        raise ValidationRuntimeError(
            "Windows validation source must live on the WSL2 Linux filesystem; "
            "/mnt/* Windows mounts are forbidden"
        )
    return normalized


def verify_wsl_checkout(
    runtime: Runtime,
    *,
    root: Path,
    capture: Capture,
    remote: str = "origin",
) -> None:
    if runtime.name != "wsl2-docker" or not runtime.compose_root:
        return
    checkout = normalize_wsl_checkout(runtime.compose_root)
    assert checkout is not None
    host_head = capture(["git", "-C", str(root), "rev-parse", "HEAD"])
    host_branch = capture(["git", "-C", str(root), "branch", "--show-current"])
    wsl_head = capture([*runtime.prefix, "git", "-C", checkout, "rev-parse", "HEAD"])
    wsl_branch = capture([*runtime.prefix, "git", "-C", checkout, "branch", "--show-current"])
    top_level = capture([*runtime.prefix, "git", "-C", checkout, "rev-parse", "--show-toplevel"])
    git_dir = capture([*runtime.prefix, "git", "-C", checkout, "rev-parse", "--git-dir"])
    status = capture([*runtime.prefix, "git", "-C", checkout, "status", "--porcelain=v1", "--untracked-files=all"])
    if top_level != checkout or git_dir != ".git":
        raise ValidationRuntimeError(
            "WSL checkout must be an independent clone with its own .git directory"
        )
    if not host_branch or wsl_branch != host_branch or wsl_head != host_head:
        raise ValidationRuntimeError(
            "WSL checkout branch/HEAD does not match the host candidate; "
            "commit and push host edits, then pull the WSL checkout before validation"
        )
    if status:
        raise ValidationRuntimeError("WSL checkout must be clean before validation")
    host_remote = capture(["git", "-C", str(root), "remote", "get-url", remote])
    wsl_remote = capture([*runtime.prefix, "git", "-C", checkout, "remote", "get-url", remote])
    if host_remote != wsl_remote:
        raise ValidationRuntimeError("WSL checkout origin does not match the host candidate")
    print(f"Validation source: {checkout} (WSL2 Linux filesystem)")


def verify_wsl_checkout_base(runtime: Runtime, base: str, *, capture: Capture) -> None:
    if runtime.name != "wsl2-docker" or not runtime.compose_root:
        return
    checkout = normalize_wsl_checkout(runtime.compose_root)
    assert checkout is not None
    capture([*runtime.prefix, "git", "-C", checkout, "cat-file", "-e", f"{base}^{{commit}}"])


def require_in_validation(*, tool: str) -> None:
    if host_os_forbids_in_validation():
        raise ValidationRuntimeError(
            f"{tool} cannot run on the Darwin/Windows host. "
            "Host validation fallback is forbidden"
        )
    if in_validation_container():
        return
    raise ValidationRuntimeError(
        f"{tool} must run inside the platform validation container. "
        "Host-side execution is forbidden"
    )


def normalize_wsl_list_output(output: str) -> str:
    # wsl.exe -l -v commonly emits UTF-16LE. After a UTF-8 decode that keeps
    # replacement characters, leftover NULs still split tokens.
    cleaned = output.replace("\x00", "").replace("\ufeff", "")
    return cleaned.replace("\r\n", "\n").replace("\r", "\n")


def decode_output(value: bytes | str | None) -> str | None:
    if value is None or isinstance(value, str):
        return value
    if value.startswith((b"\xff\xfe", b"\xfe\xff")):
        return value.decode("utf-16", errors="replace")
    if b"\x00" in value[:256]:
        return value.decode("utf-16-le", errors="replace")
    return value.decode("utf-8", errors="replace")


def parse_wsl_distributions(output: str) -> list[tuple[str, str]]:
    distributions: list[tuple[str, str]] = []
    for line in normalize_wsl_list_output(output).splitlines():
        match = re.match(r"^\s*\*?\s*(.*?)\s+(Running|Stopped)\s+2\s*$", line)
        if match and match.group(1):
            name = re.sub(r"\s*\(Default\)\s*$", "", match.group(1).strip())
            if name:
                distributions.append((name, match.group(2)))
    return distributions


def is_debian_or_ubuntu_wsl(name: str) -> bool:
    cleaned = re.sub(r"\s*\(Default\)\s*$", "", name.strip())
    return bool(WSL_DEBIAN_UBUNTU_RE.fullmatch(cleaned))


def configure_wsl_environment() -> None:
    """Forward names to WSL without placing secret values in command arguments.

    Docker's --env NAME reads the Linux client's environment. Windows variables
    reach that client only when WSLENV exports them across the process boundary.
    This changes only the current launcher process, never Windows user settings.
    """
    entries = os.environ.get("WSLENV", "").split(":")
    entries = [entry for entry in entries if entry]
    present = {entry.split("/", 1)[0] for entry in entries}
    for name in (*PROXY_ENV_NAMES, *INTEGRATION_ENV_NAMES, VALIDATION_SCOPE_ENV):
        if os.environ.get(name) and name not in present:
            entries.append(name)
            present.add(name)
    if entries:
        os.environ["WSLENV"] = ":".join(entries)


def probe_docker(
    prefix: Sequence[str] = (),
    *,
    optional_capture: OptionalCapture,
    context: str | None = None,
) -> tuple[bool, str]:
    docker_command = [*prefix, "docker"]
    if context:
        docker_command.extend(["--context", context])
    info_ok, info_output = optional_capture([*docker_command, "info"])
    if not info_ok:
        return False, info_output
    compose_ok, compose_output = optional_capture(
        [*docker_command, "compose", "version"]
    )
    if not compose_ok:
        return False, compose_output
    return True, compose_output.splitlines()[0] if compose_output else "Docker Compose"


def probe_windows_runtime(
    *,
    root: Path,
    capture: Capture,
    probe_docker_fn: ProbeDocker,
    which: Callable[[str], str | None] = shutil.which,
    wsl_checkout: str | None = None,
    require_wsl_checkout: bool = True,
) -> Runtime:
    checkout = normalize_wsl_checkout(
        wsl_checkout or os.environ.get(WSL_CHECKOUT_ENV), required=require_wsl_checkout
    )
    wsl = which("wsl.exe") or which("wsl")
    if not wsl:
        raise ValidationRuntimeError("Windows push validation requires wsl.exe")
    status = capture([wsl, "-l", "-v"])
    distributions = parse_wsl_distributions(status)
    supported = [
        (name, state)
        for name, state in distributions
        if is_debian_or_ubuntu_wsl(name)
    ]
    if not supported:
        found = ", ".join(name for name, _ in distributions) or "none"
        raise ValidationRuntimeError(
            "Windows push validation requires a WSL2 Debian or Ubuntu "
            f"distribution; found: {found}. Host Docker fallback is forbidden"
        )

    # Invoking an installed supported distribution starts it. Prefer an already
    # running one, but an idle shutdown must not require an unmanaged sleep.
    candidates = sorted(supported, key=lambda item: item[1] != "Running")
    for distro, state in candidates:
        configure_wsl_environment()
        prefix = (wsl, "-d", distro, "--exec")
        for attempt in range(6 if state == "Stopped" else 1):
            docker_ok, detail = probe_docker_fn(prefix)
            if docker_ok:
                break
            if state == "Stopped" and attempt < 5:
                time.sleep(1)
        if not docker_ok:
            continue
        selected = Runtime("wsl2-docker", prefix, checkout)
        if checkout:
            verify_wsl_checkout(selected, root=root, capture=capture)
        print(f"Runtime: WSL2/{distro} with Docker ({detail})")
        return selected
    raise ValidationRuntimeError(
        "a supported WSL2 Debian/Ubuntu distribution was found, but Docker and "
        "Docker Compose are not usable inside it. Host Docker fallback is forbidden"
    )


@contextmanager
def runtime_session(runtime: Runtime):
    """Own a foreground WSL client until this action ends; EOF releases it."""
    if runtime.name != "wsl2-docker":
        yield
        return
    process = subprocess.Popen([*runtime.prefix, "cat"], stdin=subprocess.PIPE,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if process.poll() is not None:
            raise ValidationRuntimeError("unable to hold the WSL validation session")
        yield
    finally:
        if process.stdin:
            try:
                process.stdin.close()
            except BrokenPipeError:
                pass
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.terminate()
            process.wait(timeout=10)


def probe_macos_runtime(
    *,
    optional_capture: OptionalCapture,
    which: Callable[[str], str | None] = shutil.which,
) -> Runtime:
    if not which("colima") or not which("docker"):
        raise ValidationRuntimeError(
            "macOS validation requires Colima, Docker CLI, Compose and Buildx. "
            "Other runtimes and host validation fallback are forbidden"
        )
    profile = os.environ.get("SUB2API_COLIMA_PROFILE", "").strip() or "default"
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", profile):
        raise ValidationRuntimeError("invalid SUB2API_COLIMA_PROFILE")
    status_ok, output = optional_capture(["colima", "--profile", profile, "status", "--json"])
    if not status_ok:
        raise ValidationRuntimeError(
            f"Colima profile {profile} is not ready; start or repair it and retry. "
            "Other runtimes and host validation fallback are forbidden"
        )
    try:
        status = json.loads(output)
        socket = status["docker_socket"]
        if status["runtime"] != "docker" or not isinstance(socket, str) or not socket.startswith("unix:///"):
            raise ValueError("Docker runtime with a local socket required")
        if (type(status["cpu"]) is not int or type(status["memory"]) is not int
                or status["cpu"] < 4 or status["memory"] < 8 * 1024 ** 3):
            raise ValueError("at least 4 CPUs and 8 GiB VM memory required")
    except (ValueError, TypeError, KeyError) as error:
        raise ValidationRuntimeError(
            "Colima must report a Docker runtime, local socket, at least 4 CPUs "
            "and 8 GiB VM memory for the 4-CPU/8-GiB validation container"
        ) from error
    context = "colima" if profile == "default" else f"colima-{profile}"
    engine = ["docker", "--context", context]
    context_ok, endpoint = optional_capture([
        *engine, "context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}",
    ])
    if not context_ok or endpoint.strip() != socket:
        raise ValidationRuntimeError(
            "Docker context does not match the selected Colima socket; "
            "refusing a foreign Docker endpoint"
        )
    docker_ok, detail = probe_docker(optional_capture=optional_capture, context=context)
    if not docker_ok:
        raise ValidationRuntimeError("Colima Docker daemon and Compose must both be usable")
    builder_ok, builder = optional_capture([*engine, "buildx", "inspect", context])
    # A stored Buildx instance can shadow a context with the same name. Check
    # its driver/node as well as its name before building or pruning anything.
    drivers = re.findall(r"^Driver:\s+(\S+)\s*$", builder, re.MULTILINE)
    endpoints = re.findall(r"^Endpoint:\s+(\S+)\s*$", builder, re.MULTILINE)
    states = re.findall(r"^Status:\s+(\S+)\s*$", builder, re.MULTILINE)
    if (not builder_ok or drivers != ["docker"]
            or endpoints not in ([context], [socket]) or states != ["running"]):
        raise ValidationRuntimeError(
            "Colima Buildx must be usable with the Docker driver and exactly "
            "one running node on the selected Colima endpoint"
        )
    print(f"Runtime: Colima/Docker (profile {profile}; {detail})")
    return Runtime("colima-docker", docker_context=context)


def probe_runtime(
    *,
    root: Path,
    capture: Capture,
    optional_capture: OptionalCapture,
    probe_docker_fn: ProbeDocker,
    which: Callable[[str], str | None] = shutil.which,
    system_name: str | None = None,
    wsl_checkout: str | None = None,
    require_wsl_checkout: bool = True,
) -> Runtime:
    system = system_name or platform.system()
    if system == "Windows":
        return probe_windows_runtime(
            root=root,
            capture=capture,
            probe_docker_fn=probe_docker_fn,
            which=which,
            wsl_checkout=wsl_checkout,
            require_wsl_checkout=require_wsl_checkout,
        )
    if system == "Darwin":
        return probe_macos_runtime(optional_capture=optional_capture, which=which)

    docker_ok, docker_detail = probe_docker_fn()
    if docker_ok:
        print(f"Runtime: Docker ({docker_detail})")
        return Runtime("docker")
    if system == "Linux":
        raise ValidationRuntimeError(
            "Linux validation requires a running Docker daemon. "
            "Host validation fallback is forbidden"
        )
    raise ValidationRuntimeError(f"unsupported host platform: {system}")


def validation_image_digest(root: Path) -> str:
    dockerfile = root / DOCKERFILE_RELATIVE
    if not dockerfile.is_file():
        raise ValidationRuntimeError(f"missing validation Dockerfile: {dockerfile}")
    hasher = hashlib.sha256()
    hasher.update(DOCKERFILE_RELATIVE.as_posix().encode("utf-8"))
    hasher.update(b"\0")
    hasher.update(dockerfile.read_bytes())
    hasher.update(b"\0")
    for key, value in sorted(declared_validation_pins(root).items()):
        hasher.update(key.encode("utf-8"))
        hasher.update(b"\0")
        hasher.update(value.encode("utf-8"))
        hasher.update(b"\0")
    return hasher.hexdigest()[:16]


def validation_image_ref(root: Path) -> str:
    return f"{IMAGE_NAME}:{validation_image_digest(root)}"


def validation_cache_digest(root: Path) -> str:
    hasher = hashlib.sha256()
    hasher.update(f"cache-layout:{CACHE_LAYOUT_VERSION}\0".encode("utf-8"))
    hasher.update(validation_image_digest(root).encode("utf-8"))
    hasher.update(b"\0")
    for relative in (
        Path("backend/go.mod"), Path("backend/go.sum"),
        Path("frontend/package.json"), Path("frontend/pnpm-lock.yaml"),
    ):
        path = root / relative
        if not path.is_file():
            raise ValidationRuntimeError(f"missing validation cache input: {path}")
        hasher.update(relative.as_posix().encode("utf-8"))
        hasher.update(b"\0")
        hasher.update(path.read_bytes())
        hasher.update(b"\0")
    return hasher.hexdigest()[:16]


def frontend_react_cache_digest(root: Path) -> str | None:
    """Identify candidate dependencies without rotating the Vue generation."""
    paths = [root / "frontend-react/package.json", root / "frontend-react/pnpm-lock.yaml"]
    present = [path.is_file() for path in paths]
    if not any(present):
        return None
    if not all(present):
        raise ValidationRuntimeError("frontend-react cache inputs must include both package and lockfile")
    hasher = hashlib.sha256()
    hasher.update(f"frontend-react-cache-layout:1\0{validation_cache_digest(root)}\0".encode("utf-8"))
    for path in paths:
        hasher.update(path.name.encode("utf-8"))
        hasher.update(b"\0")
        hasher.update(path.read_bytes())
        hasher.update(b"\0")
    return hasher.hexdigest()[:16]


def declared_tool_version(root: Path, name: str) -> str:
    for line in (root / ".tool-versions").read_text(encoding="utf-8").splitlines():
        fields = line.split()
        if len(fields) == 2 and fields[0] == name:
            return fields[1].removeprefix("v")
    raise ValidationRuntimeError(f".tool-versions does not declare {name}")


def declared_validation_pins(root: Path) -> dict[str, str]:
    go_match = GO_VERSION_RE.search(
        (root / "backend/go.mod").read_text(encoding="utf-8")
    )
    if not go_match:
        raise ValidationRuntimeError("backend/go.mod does not declare a Go version")
    package_paths = [root / "frontend/package.json"]
    # Historical release/finalization sources predate the candidate. Current
    # repository policy requires it, but immutable old tags keep Vue-only pins.
    if (root / "frontend-react/package.json").is_file():
        package_paths.append(root / "frontend-react/package.json")
    packages = []
    for path in package_paths:
        package = json.loads(path.read_text(encoding="utf-8"))
        pnpm_match = re.fullmatch(r"pnpm@(.+)", package.get("packageManager", ""))
        if not pnpm_match:
            raise ValidationRuntimeError(
                f"{path.relative_to(root).as_posix()} must declare packageManager as pnpm@VERSION"
            )
        packages.append((path, package, pnpm_match.group(1)))
    pnpm_versions = {version for _, _, version in packages}
    if len(pnpm_versions) != 1:
        raise ValidationRuntimeError("frontend trees must use the same pinned pnpm version")
    playwright_versions = {
        package["devDependencies"]["@playwright/test"]
        for _, package, _ in packages if "@playwright/test" in package.get("devDependencies", {})
    }
    if len(playwright_versions) > 1:
        raise ValidationRuntimeError("frontend trees must pin the same @playwright/test version")
    release_requirements = (root / ".github/release-tools/requirements-release.txt").read_text()
    yaml_match = re.search(r"^PyYAML==([0-9]+\.[0-9]+\.[0-9]+)$", release_requirements, re.MULTILINE)
    if not yaml_match:
        raise ValidationRuntimeError("release requirements must pin PyYAML")
    return {
        "GO_VERSION": go_match.group(1),
        "NODE_VERSION": NODE_VERSION,
        "PNPM_VERSION": next(iter(pnpm_versions)),
        "GOLANGCI_LINT_VERSION": declared_tool_version(root, "golangci-lint"),
        "GORELEASER_VERSION": declared_tool_version(root, "goreleaser"),
        "GOVULNCHECK_VERSION": declared_tool_version(root, "govulncheck"),
        "DOCKER_COMPOSE_VERSION": declared_tool_version(root, "docker-compose"),
        "PYYAML_VERSION": yaml_match.group(1),
        **({"PLAYWRIGHT_VERSION": next(iter(playwright_versions))}
           if playwright_versions else {}),
    }


def engine_command(runtime: Runtime) -> list[str]:
    if runtime.name == "colima-docker":
        if not runtime.docker_context:
            raise ValidationRuntimeError("Colima validation requires an explicit Docker context")
        return ["docker", "--context", runtime.docker_context]
    if runtime.name not in {"docker", "wsl2-docker"}:
        raise ValidationRuntimeError(f"unsupported validation runtime: {runtime.name}")
    return [*runtime.prefix, "docker"]


def mount_root(runtime: Runtime, root: Path) -> str:
    return runtime.compose_root or str(root)


def container_path(host_path: Path, runtime: Runtime, root: Path) -> str:
    resolved = host_path.resolve()
    try:
        relative = resolved.relative_to(root.resolve())
    except ValueError as error:
        raise ValidationRuntimeError(
            f"path is outside the repository and cannot be mounted: {resolved}"
        ) from error
    return f"{mount_root(runtime, root).rstrip('/')}/{relative.as_posix()}"


def runtime_user(runtime: Runtime, *, capture: Capture) -> str | None:
    if runtime.name == "wsl2-docker":
        uid = capture([*runtime.prefix, "id", "-u"])
        gid = capture([*runtime.prefix, "id", "-g"])
        return f"{uid}:{gid}"
    if hasattr(os, "getuid") and hasattr(os, "getgid"):
        return f"{os.getuid()}:{os.getgid()}"
    return None


def wsl_home_directory(runtime: Runtime, *, capture: Capture) -> str:
    value = capture([*runtime.prefix, "printenv", "HOME"])
    if not posixpath.isabs(value) or posixpath.normpath(value) == "/" or any(character in value for character in "\r\n"):
        raise ValidationRuntimeError("invalid WSL home; refusing cache/report path")
    return posixpath.normpath(value)


def host_cache_root(runtime: Runtime) -> Path:
    # Named Colima VMs cannot see one another's active containers. Give each
    # profile a separate host cache root so cleanup cannot delete a live peer's
    # mounts. Keep the default profile's deterministic dependency cache reusable.
    name = "sub2api-validation"
    if runtime.name == "colima-docker":
        context = runtime.docker_context or ""
        if not re.fullmatch(r"colima(?:-[A-Za-z0-9][A-Za-z0-9_.-]*)?", context):
            raise ValidationRuntimeError("invalid Colima cache context")
        if context != "colima":
            name += f"-{context}"
    return home_directory() / ".cache" / name


def cache_mounts(
    runtime: Runtime,
    *,
    root: Path,
    capture: Capture,
    generation: str | None = None,
    frontend_react_generation: str | None = None,
) -> list[tuple[str, str]]:
    generation = generation or validation_cache_digest(root)
    candidate_generation = (frontend_react_generation if frontend_react_generation is not None
                            else frontend_react_cache_digest(root))
    candidate_enabled = candidate_generation is not None
    if runtime.name == "wsl2-docker":
        base = posixpath.join(wsl_home_directory(runtime, capture=capture),
                              ".cache/sub2api-validation", generation)
        candidate_base = (posixpath.join(wsl_home_directory(runtime, capture=capture),
                                        ".cache/sub2api-validation", candidate_generation)
                          if candidate_enabled else None)
        directories = [
            f"{base}/go/golangci-lint", f"{base}/go/xdg-cache", f"{base}/pnpm",
            f"{base}/frontend-node-modules",
        ]
        mounts = [
            (f"{base}/go", f"{CONTAINER_HOME}/go"),
            (f"{base}/pnpm", f"{CONTAINER_HOME}/pnpm"),
            (f"{base}/frontend-node-modules", f"{mount_root(runtime, root)}/frontend/node_modules"),
        ]
        if candidate_base is not None:
            directories.append(f"{candidate_base}/frontend-react-node-modules")
            mounts.append((f"{candidate_base}/frontend-react-node-modules",
                           f"{mount_root(runtime, root)}/frontend-react/node_modules"))
        capture([*runtime.prefix, "mkdir", "-p", *directories])
        return mounts
    base = host_cache_root(runtime) / generation
    (base / "go").mkdir(parents=True, exist_ok=True)
    (base / "pnpm").mkdir(parents=True, exist_ok=True)
    (base / "go" / "golangci-lint").mkdir(parents=True, exist_ok=True)
    (base / "go" / "xdg-cache").mkdir(parents=True, exist_ok=True)
    (base / "frontend-node-modules").mkdir(parents=True, exist_ok=True)
    mounts = [
        (str(base / "go"), f"{CONTAINER_HOME}/go"),
        (str(base / "pnpm"), f"{CONTAINER_HOME}/pnpm"),
        (str(base / "frontend-node-modules"), f"{mount_root(runtime, root)}/frontend/node_modules"),
    ]
    if candidate_enabled:
        candidate_root = host_cache_root(runtime) / str(candidate_generation)
        (candidate_root / "frontend-react-node-modules").mkdir(parents=True, exist_ok=True)
        mounts.append((str(candidate_root / "frontend-react-node-modules"),
                       f"{mount_root(runtime, root)}/frontend-react/node_modules"))
    return mounts


def image_inspect_command(runtime: Runtime, image: str) -> list[str]:
    engine = engine_command(runtime)
    return [*engine, "image", "inspect", image]


def bind_mount_args(runtime: Runtime, source: str, target: str) -> list[str]:
    return ["--volume", f"{source}:{target}"]


def worktree_git_mount(runtime: Runtime, root: Path) -> list[str]:
    """Mount a linked worktree's shared Git metadata, without its other trees."""
    marker = root / ".git"
    if not marker.is_file():
        return []
    if runtime.name == "wsl2-docker":
        raise ValidationRuntimeError(
            "WSL validation requires an independent clone, not a linked worktree"
        )
    declaration = marker.read_text(encoding="utf-8").strip()
    if not declaration.startswith("gitdir: "):
        raise ValidationRuntimeError("invalid linked-worktree .git declaration")
    git_dir = (root / declaration.removeprefix("gitdir: ")).resolve()
    common_marker = git_dir / "commondir"
    common = (
        (git_dir / common_marker.read_text(encoding="utf-8").strip()).resolve()
        if common_marker.is_file()
        else git_dir
    )
    try:
        common.relative_to(root.resolve())
        return []
    except ValueError:
        pass
    return bind_mount_args(runtime, str(common), str(common))


@contextmanager
def wsl_source_git_args(runtime: Runtime, root: Path, *, capture: Capture):
    if runtime.name != "wsl2-docker":
        yield []
        return

    checkout = normalize_wsl_checkout(mount_root(runtime, root))
    assert checkout is not None
    args = ["--env", f"{SOURCE_GIT_ROOT_ENV}={checkout}"]
    for setting, (name, default) in SOURCE_GIT_SETTINGS.items():
        value = capture([
            *runtime.prefix, "git", "-C", checkout, "config", "--get", "--default", default, setting,
        ])
        args.extend(["--env", f"{name}={value}"])
    yield args


def validation_network_args(runtime: Runtime) -> list[str]:
    network = os.environ.get("SUB2API_VALIDATION_DOCKER_NETWORK", "").strip()
    mode = os.environ.get("SUB2API_VALIDATION_WSL_NETWORK", "").strip()
    if network:
        if (mode or network in {"host", "none", "bridge"}
                or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", network)):
            raise ValidationRuntimeError(
                "SUB2API_VALIDATION_DOCKER_NETWORK requires one project-owned network name "
                "(not host, none or bridge) "
                "and cannot be combined with SUB2API_VALIDATION_WSL_NETWORK"
            )
        return ["--network", network]
    if not mode:
        return []
    if mode != "host" or runtime.name != "wsl2-docker":
        raise ValidationRuntimeError(
            "SUB2API_VALIDATION_WSL_NETWORK only supports host with WSL2 Docker"
        )
    return ["--network", "host"]


def proxy_endpoint_is_loopback(value: str) -> bool:
    """Report whether a proxy URL points at the client's own loopback interface."""
    candidate = value.strip()
    if not candidate:
        return False
    if "://" not in candidate:
        candidate = f"http://{candidate}"
    try:
        host = urlsplit(candidate).hostname
    except ValueError:
        return False
    return bool(host) and host.lower() in LOOPBACK_PROXY_HOSTS


def forwarded_proxy_env_names(runtime: Runtime) -> tuple[str, ...]:
    """Proxy variables whose value the target container can actually reach.

    A loopback listener belongs to the client's own network namespace. Containers
    on a project-owned network cannot reach it, so forwarding the name converts a
    reachable registry into ECONNREFUSED and fails otherwise unrelated checks.
    Host-network runs share the client's loopback and keep every proxy.
    """
    present = tuple(name for name in PROXY_ENV_NAMES if os.environ.get(name))
    if validation_network_args(runtime) == ["--network", "host"]:
        return present
    return tuple(
        name
        for name in present
        if name not in PROXY_ENDPOINT_ENV_NAMES
        or not proxy_endpoint_is_loopback(os.environ[name])
    )


def dropped_loopback_proxy_env_names(runtime: Runtime) -> tuple[str, ...]:
    """Names withheld because their endpoint cannot be reached from the container."""
    forwarded = forwarded_proxy_env_names(runtime)
    return tuple(
        name for name in PROXY_ENV_NAMES
        if os.environ.get(name) and name not in forwarded
    )


def image_build_command(runtime: Runtime, root: Path, image: str) -> list[str]:
    dockerfile = container_path(root / DOCKERFILE_RELATIVE, runtime, root)
    context = container_path(root / "deploy", runtime, root)
    command = [
        *engine_command(runtime),
        "build",
        "-t",
        image,
        "-f",
        dockerfile,
    ]
    if runtime.docker_context:
        command.extend(["--builder", runtime.docker_context])
    if runtime.name == "wsl2-docker":
        command.extend(validation_network_args(runtime))
    for name in forwarded_proxy_env_names(runtime):
        # Docker's predefined proxy arguments are inherited by name. Their
        # values must not appear in argv, logs, Dockerfile ENV or image IDs.
        command.extend(["--build-arg", name])
    for key, value in declared_validation_pins(root).items():
        command.extend(["--build-arg", f"{key}={value}"])
    command.append(context)
    return command


def validation_run_command(
    runtime: Runtime,
    argv: Sequence[str],
    *,
    root: Path,
    image: str,
    user: str | None,
    caches: Sequence[tuple[str, str]],
    cache_generation: str | None = None,
) -> list[str]:
    repo = mount_root(runtime, root)
    command = [
        *engine_command(runtime),
        "run",
        "--rm",
        *validation_network_args(runtime),
        "--cpus",
        "4",
        "--memory",
        "8G",
        "--label",
        f"{VALIDATION_LABEL_KEY}={image.rsplit(':', 1)[-1]}",
        *bind_mount_args(runtime, repo, repo),
        *worktree_git_mount(runtime, root),
        "--workdir",
        repo,
        "--env",
        f"{IN_VALIDATION_ENV}=1",
        "--env",
        "PYTHONDONTWRITEBYTECODE=1",
        "--env",
        "PYTHONUNBUFFERED=1",
        "--env",
        f"HOME={CONTAINER_HOME}",
        "--env",
        f"GOPATH={CONTAINER_HOME}/go",
        "--env",
        f"GOCACHE={CONTAINER_HOME}/go/cache",
        "--env",
        f"GOMODCACHE={CONTAINER_HOME}/go/pkg/mod",
        "--env",
        f"PNPM_HOME={CONTAINER_HOME}/pnpm",
        "--env",
        # Otherwise a Windows project mount can select a store on that disk,
        # forcing cross-filesystem copies despite the Linux node_modules mount.
        f"npm_config_store_dir={CONTAINER_HOME}/pnpm/store",
        "--env",
        f"GOLANGCI_LINT_CACHE={CONTAINER_HOME}/go/golangci-lint",
        "--env",
        "COREPACK_ENABLE_NETWORK=0",
        "--env",
        "COREPACK_ENABLE_DOWNLOAD_PROMPT=0",
        "--env",
        "GOMAXPROCS=4",
        "--env",
        # Leave headroom for non-Go memory in the fixed 8-GiB VM. This is a
        # per-process soft managed-memory target, not a hard RSS limit.
        "GOMEMLIMIT=6GiB",
        "--env",
        # Node's default heap depends on host memory, even with the same
        # container limit. Production vue-tsc builds exceed a 2-GiB heap.
        "NODE_OPTIONS=--max-old-space-size=4096",
        "--env",
        "GOFLAGS=-p=2",
        "--env",
        "GIT_CONFIG_COUNT=3",
        "--env",
        "GIT_CONFIG_KEY_0=safe.directory",
        "--env",
        "GIT_CONFIG_VALUE_0=*",
        "--env",
        "GIT_CONFIG_KEY_1=commit.gpgsign",
        "--env",
        "GIT_CONFIG_VALUE_1=false",
        "--env",
        "GIT_CONFIG_KEY_2=tag.gpgsign",
        "--env",
        "GIT_CONFIG_VALUE_2=false",
        "--env",
        f"GIT_AUTHOR_NAME={VALIDATION_GIT_NAME}",
        "--env",
        f"GIT_AUTHOR_EMAIL={VALIDATION_GIT_EMAIL}",
        "--env",
        f"GIT_COMMITTER_NAME={VALIDATION_GIT_NAME}",
        "--env",
        f"GIT_COMMITTER_EMAIL={VALIDATION_GIT_EMAIL}",
        "--env",
        f"{HOST_CHECKED_REMOTE_TAG_ENV}=1",
    ]
    if user:
        command.extend(["--user", user])
    for name in (*forwarded_proxy_env_names(runtime), *INTEGRATION_ENV_NAMES, VALIDATION_SCOPE_ENV):
        if os.environ.get(name):
            # The engine inherits the value without placing it in the command
            # line, process list, or validation logs.
            command.extend(["--env", name])
    for source, destination in caches:
        command.extend(bind_mount_args(runtime, source, destination))
    command.append(image)
    command.extend(str(item) for item in argv)
    return command


def ensure_validation_image(
    runtime: Runtime,
    *,
    root: Path,
    optional_capture: OptionalCapture,
    run_step: Callable[[str, Sequence[str]], None],
    allow_build: bool = True,
) -> str:
    if in_validation_container():
        raise ValidationRuntimeError(
            "refusing to build or launch a nested validation container"
        )
    image = validation_image_ref(root)
    inspect = image_inspect_command(runtime, image)
    exists, _ = optional_capture(inspect)
    if exists:
        print(f"Validation image: {image}")
        return image
    if not allow_build:
        raise ValidationRuntimeError(
            f"validation image {image} is missing and rebuild was disabled. "
            "Host validation fallback is forbidden"
        )
    run_step("Build validation image", image_build_command(runtime, root, image))
    exists, detail = optional_capture(inspect)
    if not exists:
        raise ValidationRuntimeError(
            f"validation image build finished, but {image} is still missing: "
            f"{detail[-500:] if detail else 'inspect failed'}. "
            "Host validation fallback is forbidden"
        )
    print(f"Validation image: {image}")
    return image


def launch_in_validation(
    runtime: Runtime,
    argv: Sequence[str],
    *,
    root: Path,
    capture: Capture,
    run_step: Callable[[str, Sequence[str]], None],
    toolchain_root: Path | None = None,
    reports: bool = False,
) -> None:
    if in_validation_container():
        raise ValidationRuntimeError(
            "refusing to launch a nested validation container"
        )
    inputs = toolchain_root or root
    image = validation_image_ref(inputs)
    cache_generation = validation_cache_digest(inputs)
    frontend_react_generation = frontend_react_cache_digest(inputs)
    try:
        caches = cache_mounts(runtime, root=root, capture=capture, generation=cache_generation,
                              frontend_react_generation=frontend_react_generation)
        if reports:
            caches.append(validation_report_mount(runtime, capture=capture))
        command = validation_run_command(
            runtime,
            argv,
            root=root,
            image=image,
            user=runtime_user(runtime, capture=capture),
            caches=caches,
            cache_generation=cache_generation,
        )
        if reports:
            index = command.index(image)
            command[index:index] = ["--env", "SUB2API_VALIDATION_REPORT_DIR=/tmp/sub2api-validation-report",
                                    "--env", f"SUB2API_VALIDATION_IMAGE_GENERATION={validation_image_digest(inputs)}",
                                    "--env", f"SUB2API_VALIDATION_CACHE_GENERATION={cache_generation}"]
        dropped = dropped_loopback_proxy_env_names(runtime)
        if dropped:
            # Credential-free diagnostic: variable names only, never proxy values.
            print(
                "Validation container network is not host; withholding loopback proxy "
                f"{', '.join(dropped)}, so container traffic uses direct egress. "
                "Set SUB2API_VALIDATION_WSL_NETWORK=host to reuse a host-loopback proxy."
            )
        with wsl_source_git_args(runtime, root, capture=capture) as git_args:
            index = command.index(image)
            command[index:index] = git_args
            run_step("In-container validation", command)
    except BaseException:
        try:
            cleanup_validation_runtime(
                runtime,
                image=image,
                cache_generation=cache_generation,
                frontend_react_generation=frontend_react_generation,
                capture=capture,
                run_step=run_step,
            )
        except Exception as cleanup_error:
            print(f"Warning: validation cleanup failed: {cleanup_error}")
        raise
    else:
        cleanup_validation_runtime(
            runtime,
            image=image,
            cache_generation=cache_generation,
            frontend_react_generation=frontend_react_generation,
            capture=capture,
            run_step=run_step,
        )


def validation_report_mount(runtime: Runtime, *, capture: Capture) -> tuple[str, str]:
    """Evidence is persistent state, separate from disposable dependency caches."""
    if runtime.name == "wsl2-docker":
        linux_home = wsl_home_directory(runtime, capture=capture)
        source = posixpath.join(linux_home, ".local/state/sub2api-validation/reports")
        capture([*runtime.prefix, "mkdir", "-p", source])
        capture([*runtime.prefix, "chmod", "700", source])
    else:
        path = home_directory() / ".local/state/sub2api-validation/reports"
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
        source = str(path)
    print(f"Validation summaries: {source}")
    return source, "/tmp/sub2api-validation-report"


def remove_validation_cache(path: Path) -> None:
    """Remove an owned cache tree, including Go's read-only module directories."""
    if path.is_symlink():
        path.unlink()
        return
    if not path.exists():
        return
    # Only directory entries need write access for deletion. Do not follow
    # symlinks or change the modes of reusable caches outside this tree.
    for directory, _, _ in os.walk(path, followlinks=False):
        entry = Path(directory)
        entry.chmod(entry.stat().st_mode | stat.S_IRUSR | stat.S_IWUSR | stat.S_IXUSR)
    shutil.rmtree(path)


def sweep_orphan_fixtures(
    engine: Sequence[str],
    *,
    capture: Capture,
    run_step: Callable[[str, Sequence[str]], None],
) -> None:
    """Remove disposable fixtures left behind by a killed launcher.

    Fixtures run outside the one-shot validation container, so neither `--rm` nor
    an ExitStack callback reclaims them after a hard kill; only a label sweep
    does. Containers are forced out first because a network cannot be removed
    while a container is still attached to it.

    The run being cleaned up still owns its fixtures: launch_in_validation calls
    cleanup before the fixture context exits, so the network recorded in the
    environment is that run's and must never be reclaimed here.
    """
    active = os.environ.get("SUB2API_VALIDATION_DOCKER_NETWORK", "").strip()
    names = capture([*engine, "container", "ls", "--all", "--format", "{{.Names}}",
                     "--filter", f"label={FIXTURE_LABEL_KEY}"]).split()
    for name in names:
        if active and name.startswith(f"{active}-"):
            continue
        run_step(
            "Remove orphan validation fixture container",
            [*engine, "container", "rm", "-f", "-v", name],
        )
    networks = capture([*engine, "network", "ls", "--format", "{{.Name}}",
                        "--filter", f"label={FIXTURE_LABEL_KEY}"]).split()
    for network in networks:
        if active and network == active:
            continue
        try:
            capture([*engine, "network", "rm", network])
        except Exception:
            # Best effort: a concurrent run may still hold the network, and
            # cleanup must never fail the validation it is cleaning up after.
            pass


def cleanup_validation_runtime(
    runtime: Runtime,
    *,
    image: str | None = None,
    cache_generation: str | None = None,
    frontend_react_generation: str | None = None,
    root: Path | None = None,
    capture: Capture,
    run_step: Callable[[str, Sequence[str]], None],
) -> None:
    """Retain the current validation generation and remove stale generations.

    Validation containers use --rm, so their writable snapshots are already
    removed. Cleanup is scoped to deterministic Sub2API validation images and
    cache directories and never invokes a global runtime prune.

    `image` and `cache_generation` may be omitted and derived from `root`; this
    keeps the push_cli pre-run cleanup cheap to call without eagerly computing
    the digests (and reading the validation Dockerfile) at the call site.
    Both current frontend generations are retained; only stale ones are removed.
    """
    if image is None or cache_generation is None or (frontend_react_generation is None and root is not None):
        if root is None:
            raise ValidationRuntimeError(
                "cleanup_validation_runtime requires root when image, cache or "
                "candidate generation is omitted"
            )
        if image is None:
            image = validation_image_ref(root)
        if cache_generation is None:
            cache_generation = validation_cache_digest(root)
        if frontend_react_generation is None:
            frontend_react_generation = frontend_react_cache_digest(root)

    if not VALIDATION_GENERATION_RE.fullmatch(cache_generation):
        raise ValidationRuntimeError(
            f"invalid validation cache generation: {cache_generation!r}"
        )
    if (frontend_react_generation is not None
            and not VALIDATION_GENERATION_RE.fullmatch(frontend_react_generation)):
        raise ValidationRuntimeError(
            f"invalid candidate validation cache generation: {frontend_react_generation!r}"
        )
    current_generations = {cache_generation}
    if frontend_react_generation is not None:
        current_generations.add(frontend_react_generation)
    engine = engine_command(runtime)
    current_tag = image.rsplit(":", 1)[-1]
    if not VALIDATION_GENERATION_RE.fullmatch(current_tag):
        raise ValidationRuntimeError(f"invalid validation image reference: {image!r}")
    active = capture([*engine, "container", "ls", "--quiet", "--filter",
                      f"label={VALIDATION_LABEL_KEY}", "--filter", "status=running"])
    if active.strip():
        print("Validation cleanup deferred: another project validation is running.")
        return
    sweep_orphan_fixtures(engine, capture=capture, run_step=run_step)
    # Remove orphan references before attempting any stale image deletion.
    for status in ("exited", "created"):
        listed = capture([*engine, "container", "ls", "--all", "--quiet",
                          "--filter", f"label={VALIDATION_LABEL_KEY}", "--filter", f"status={status}"])
        for container_id in listed.split():
            run_step("Remove orphan validation container", [*engine, "container", "rm", container_id])
    image_list_command = [*engine, "image", "list"]
    image_list_command.extend(["--format", "table {{.Repository}}\t{{.Tag}}"])
    image_list = capture(image_list_command)
    for line in image_list.splitlines()[1:]:
        fields = line.split()
        if len(fields) < 2:
            continue
        repository, tag = fields[:2]
        if repository not in {IMAGE_NAME, f"localhost/{IMAGE_NAME}"}:
            continue
        if not VALIDATION_GENERATION_RE.fullmatch(tag):
            continue
        reference = f"{repository}:{tag}"
        if tag == current_tag:
            continue
        run_step(
            "Remove stale validation image",
            [*engine, "image", "rm", reference],
        )

    if runtime.name == "wsl2-docker":
        cache_root = posixpath.join(wsl_home_directory(runtime, capture=capture), ".cache/sub2api-validation")
        run_step(
            "Initialize validation cache root",
            [*runtime.prefix, "mkdir", "-p", cache_root],
        )
        generations = capture(
            [
                *runtime.prefix,
                "find",
                cache_root,
                "-mindepth",
                "1",
                "-maxdepth",
                "1",
                "-type",
                "d",
            ]
        )
        # Default find output avoids a literal newline argument being changed
        # by Windows/WSL command-line serialization. Only direct children of
        # this project cache may be considered for removal.
        for path in generations.splitlines():
            if not path.startswith(cache_root + "/"):
                continue
            generation = path[len(cache_root) + 1:]
            if generation in current_generations:
                continue
            if (
                VALIDATION_GENERATION_RE.fullmatch(generation)
                or generation in LEGACY_CACHE_DIRECTORIES
            ):
                run_step(
                    "Remove stale validation cache",
                    [*runtime.prefix, "rm", "-rf", f"{cache_root}/{generation}"],
                )
        run_step("Remove legacy temporary validation cache", [
            *runtime.prefix, "rm", "-rf", "/tmp/sub2api-validation-cache",
        ])
    else:
        cache_root = host_cache_root(runtime)
        if cache_root.exists():
            for path in cache_root.iterdir():
                if path.name in current_generations:
                    continue
                if path.is_symlink():
                    path.unlink()
                elif path.is_dir():
                    remove_validation_cache(path)


    # Current images keep their layers; obsolete validation build records must
    # not outlive removed image generations in BuildKit's independent cache.
    prune_validation_build_cache(runtime, capture=capture, run_step=run_step)


def validation_build_cache_ids(records: Sequence[dict]) -> list[str]:
    """Identify only the validation Dockerfile chain, excluding generic bases.

    The marker-producing layer is an ownership anchor. Do not infer ownership
    from age, size, an unused flag or a generic WORKDIR/apt description alone.
    """
    entries = {entry["ID"]: entry for entry in records
               if isinstance(entry.get("ID"), str)
               and re.fullmatch(r"[a-z0-9]{25}", entry["ID"])}
    owned = {key for key, entry in entries.items()
             if "/etc/sub2api-validation" in entry.get("Description", "")}
    pending = list(owned)
    while pending:
        entry = entries[pending.pop()]
        for parent in entry.get("Parents") or []:
            if parent in entries and parent not in owned and not entries[parent].get("Description", "").startswith("pulled from "):
                owned.add(parent)
                pending.append(parent)
    changed = True
    while changed:
        changed = False
        for key, entry in entries.items():
            description = entry.get("Description", "")
            continuation = ("/opt/sub2api-playwright" in description
                            or "corepack prepare" in description
                            or "github.com/docker/compose/releases/download/" in description
                            or description.endswith("WORKDIR /workspace"))
            if key not in owned and continuation and any(parent in owned for parent in entry.get("Parents") or []):
                owned.add(key)
                changed = True
    # Shared records are referenced by retained images. Deleting them removes
    # only reusable build metadata, not layer storage. See buildx du's Shared.
    return sorted(key for key in owned if not entries[key].get("Shared", False))


def prune_validation_build_cache(runtime: Runtime, *, capture: Capture,
                                 run_step: Callable[[str, Sequence[str]], None]) -> None:
    engine = engine_command(runtime)
    builder = ["--builder", runtime.docker_context] if runtime.docker_context else []
    output = capture([*engine, "buildx", "du", *builder, "--format=json"])
    try:
        records = [json.loads(line) for line in output.splitlines() if line.strip()]
        ids = validation_build_cache_ids(records)
    except (ValueError, TypeError, AttributeError) as error:
        raise ValidationRuntimeError("cannot safely identify validation BuildKit records") from error
    if ids:
        run_step("Remove owned validation build cache", [
            *engine, "buildx", "prune", *builder, "--all", "--force", "--filter",
            "id~=^(" + "|".join(ids) + ")$",
        ])


def purge_validation_resources(
    runtime: Runtime,
    *,
    root: Path,
    capture: Capture,
    run_step: Callable[[str, Sequence[str]], None],
) -> None:
    """Manually remove every Sub2API validation image, cache generation, and
    project container.

    Only the explicit `push-cli clean --yes` action calls this: deleting the
    current generation forces the next run to rebuild the whole toolchain and
    re-download every dependency, so it is never automatic. Scope stays inside
    sub2api-validation resources; no global prune (container/image/builder/
    volume/system) is ever invoked.
    """

    engine = engine_command(runtime)
    # Fixtures run outside the one-shot container and are never autoreclaimed.
    sweep_orphan_fixtures(engine, capture=capture, run_step=run_step)
    # Release references before removing images. Manual clean explicitly owns
    # all project containers; ordinary cleanup still sweeps stopped ones only.
    listed = capture([*engine, "container", "ls", "--all", "--quiet",
                      "--filter", f"label={VALIDATION_LABEL_KEY}"])
    for container_id in listed.split():
        run_step("Stop validation container", [*engine, "container", "stop", container_id])
        # --rm containers disappear when stopped; remove only surviving refs.
        remaining = capture([*engine, "container", "ls", "--all", "--quiet",
                             "--filter", f"label={VALIDATION_LABEL_KEY}", "--filter", f"id={container_id}"])
        if container_id in remaining.split():
            run_step("Remove validation container", [*engine, "container", "rm", container_id])
    list_command = [*engine, "image", "list"]
    list_command.extend(["--format", "table {{.Repository}}\t{{.Tag}}"])
    for line in capture(list_command).splitlines()[1:]:
        fields = line.split()
        if len(fields) < 2:
            continue
        repository, tag = fields[:2]
        if repository not in {IMAGE_NAME, f"localhost/{IMAGE_NAME}"}:
            continue
        run_step(
            "Remove validation image",
            [*engine, "image", "rm", f"{repository}:{tag}"],
        )
    if runtime.name == "wsl2-docker":
        linux_home = wsl_home_directory(runtime, capture=capture)
        run_step("Remove validation dependency cache", [
            *runtime.prefix, "rm", "-rf", "--",
            posixpath.join(linux_home, ".cache/sub2api-validation"),
        ])
        run_step(
            "Remove validation cache",
            [*runtime.prefix, "rm", "-rf", "/tmp/sub2api-validation-cache"],
        )
    else:
        remove_validation_cache(host_cache_root(runtime))
    prune_validation_build_cache(runtime, capture=capture, run_step=run_step)
