"""Live validation output and durable summaries without captured user content."""

from collections import deque
from contextlib import contextmanager
from datetime import datetime, timezone
try:
    import fcntl
except ImportError:  # Windows hosts may import push-cli; reports only run in Linux.
    fcntl = None
import json
import math
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import tempfile
import threading
import time


ACTIVE_REPORT = None
_REPORT_MODE = 0o600
_REPORT_NAME_RE = re.compile(
    r"^\d{8}T\d{6}\.\d{6}Z-(?P<report_id>[0-9a-f]{32})\.json$"
)
_LEASE_MAGIC = b"sub2api-validation-report-v1\n"
_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_NONBLOCK = getattr(os, "O_NONBLOCK", 0)
_MAX_REPORT_BYTES = 8 * 1024 * 1024


class _Lease:
    def __init__(self, stream, path):
        self.stream = stream
        self.fd = stream.fileno()
        self.path = path

    def release(self, unlink=False):
        try:
            if unlink:
                _unlink_if_same(self.path, os.fstat(self.fd))
        finally:
            self.stream.close()


class _ReportHandle:
    """Keep a published report inode open for live identity checks."""

    def __init__(self, stream):
        self.stream = stream
        self.fd = stream.fileno()

    def stat(self):
        return os.fstat(self.fd)

    def close(self):
        stream, self.stream = self.stream, None
        if stream is not None:
            try:
                stream.close()
            except OSError:
                pass


def configure_console():
    # Windows pipes can default to a legacy code page. Live Unicode tool
    # output must not abort an otherwise successful validation action.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")


def stream(command, *, cwd, lock, label):
    started = time.monotonic()
    stopped = threading.Event()
    tail = deque(maxlen=80)
    process = subprocess.Popen(command, cwd=cwd, text=True, encoding="utf-8", errors="replace",
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    def heartbeat():
        while not stopped.wait(20):
            with lock:
                print(f"[{label}] running for {time.monotonic() - started:.0f}s", flush=True)
    reporter = threading.Thread(target=heartbeat, daemon=True)
    reporter.start()
    try:
        for line in process.stdout:
            line = line.rstrip("\n")
            tail.append(line)
            with lock:
                print(f"[{label}]", line, flush=True)
        return subprocess.CompletedProcess(command, process.wait(), "\n".join(tail))
    finally:
        stopped.set()
        reporter.join()
        process.stdout.close()
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def resources():
    result = {"scope": "whole-validation-container"}
    for name in ("memory.peak", "memory.max", "cpu.stat"):
        try:
            result[name] = (Path("/sys/fs/cgroup") / name).read_text().strip()
        except OSError:
            pass
    return result


class Report:
    def __init__(self, directory, metadata):
        directory = Path(directory)
        _prepare_directory(directory)
        # A live report owns an advisory lock until its summary is written.
        # The kernel releases it even when the container is forcibly stopped.
        _recover_abandoned_reports(directory)
        self.lock = threading.Lock()
        self.started = time.monotonic()
        for _ in range(16):
            report_id = secrets.token_hex(16)
            name = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ") + f"-{report_id}.json"
            path = directory / name
            try:
                lease = _create_lease(path.with_name(name + ".lock"), report_id)
            except FileExistsError:
                continue
            if os.path.lexists(path):
                lease.release(unlink=True)
                continue
            break
        else:
            raise RuntimeError("could not allocate a unique validation report")
        self.path = path
        self.lease_path = lease.path
        self.lease = lease
        self.report_handle = None
        self.data = {"schema": 1, "report_id": report_id, "status": "running",
                     "metadata": metadata, "steps": []}
        try:
            self.save()
        except BaseException:
            self.release_lease()
            raise

    def save(self):
        previous = self.report_handle
        self.report_handle = _save_report(self.path, self.data, previous)
        if previous is not None:
            previous.close()

    def _close_report(self):
        handle, self.report_handle = self.report_handle, None
        if handle is not None:
            handle.close()

    def release_lease(self, unlink=True):
        try:
            self._close_report()
        finally:
            lease, self.lease = self.lease, None
            if lease is not None:
                lease.release(unlink=unlink)

    def step(self, name, lane, seconds, returncode, queued_seconds=0):
        # Deliberately exclude argv, stdout/stderr, env values and payloads.
        with self.lock:
            self.data["steps"].append({"name": name, "lane": lane, "seconds": seconds,
                                       "queued_seconds": queued_seconds, "returncode": returncode})
            self.save()

    def finish(self, status):
        saved = False
        try:
            with self.lock:
                self.data.update(status=status, seconds=time.monotonic() - self.started,
                                 resources=resources())
                self.save()
                saved = True
        finally:
            # Keep the sidecar when the terminal write failed so a later run
            # can still identify and recover the report as interrupted.
            self.release_lease(unlink=saved)
        print(f"Validation execution summary: {self.path}", flush=True)


def _prepare_directory(directory):
    try:
        current = os.stat(directory, follow_symlinks=False)
    except FileNotFoundError:
        directory.mkdir(parents=True, mode=0o700, exist_ok=True)
        current = os.stat(directory, follow_symlinks=False)
    if not stat.S_ISDIR(current.st_mode):
        raise RuntimeError("validation report directory must be a real directory")


def _same_file(left, right):
    return (stat.S_ISREG(left.st_mode) and stat.S_ISREG(right.st_mode)
            and os.path.samestat(left, right))


def _lstat_regular(path):
    try:
        info = os.lstat(path)
    except OSError:
        return None
    return info if stat.S_ISREG(info.st_mode) else None


def _unlink_if_same(path, expected):
    current = _lstat_regular(path)
    if current is None or not _same_file(current, expected):
        return False
    os.unlink(path)
    return True


def _lease_message(report_id):
    return _LEASE_MAGIC + report_id.encode("ascii") + b"\n"


def _open_nofollow(path, mode, flags):
    open_flags = flags | _NOFOLLOW | _NONBLOCK
    return open(path, mode, opener=lambda target, _: os.open(target, open_flags, _REPORT_MODE))


def _create_lease(path, report_id):
    if fcntl is None:
        raise RuntimeError("validation reports require advisory file locking")
    stream = _open_nofollow(path, "w+b", os.O_RDWR | os.O_CREAT | os.O_EXCL)
    lease = _Lease(stream, path)
    created = None
    try:
        created = os.fstat(lease.fd)
        if not stat.S_ISREG(created.st_mode):
            raise RuntimeError("validation report lease must be a regular file")
        os.fchmod(lease.fd, _REPORT_MODE)
        fcntl.flock(lease.fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        lease.stream.write(_lease_message(report_id))
        lease.stream.flush()
        return lease
    except BaseException:
        try:
            if created is not None:
                _unlink_if_same(path, created)
        finally:
            lease.stream.close()
        raise


def _acquire_existing_lease(path):
    if fcntl is None or (expected := _lstat_regular(path)) is None:
        return None
    stream = None
    try:
        stream = _open_nofollow(path, "r+b", os.O_RDWR)
        if not _same_file(os.fstat(stream.fileno()), expected):
            raise OSError("validation report lease changed while opening")
        fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        return _Lease(stream, path)
    except OSError:
        if stream is not None:
            stream.close()
        return None


def _lease_matches(lease, report_id):
    expected = _lease_message(report_id)
    try:
        lease.stream.seek(0)
        return lease.stream.read(len(expected) + 1) == expected
    except (OSError, ValueError):
        return False


def _read_regular_file(path):
    expected = _lstat_regular(path)
    if expected is None:
        return None
    handle = None
    try:
        handle = _ReportHandle(_open_nofollow(path, "rb", os.O_RDONLY))
        if not _same_file(handle.stat(), expected):
            handle.close()
            return None
        payload = handle.stream.read(_MAX_REPORT_BYTES + 1)
    except OSError:
        if handle is not None:
            handle.close()
        return None
    if len(payload) > _MAX_REPORT_BYTES:
        handle.close()
        return None
    return payload, handle


def _save_report(path, data, previous_handle=None):
    payload = (json.dumps(data, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")
    temporary = None
    stream = None
    handle = None
    try:
        stream = tempfile.NamedTemporaryFile(
            mode="wb", prefix=f".{path.name}.", suffix=".tmp",
            dir=path.parent, delete=False,
        )
        temporary = Path(stream.name)
        handle = _ReportHandle(stream)
        os.fchmod(handle.fd, _REPORT_MODE)
        stream.write(payload)
        stream.flush()
        os.fsync(handle.fd)
        if previous_handle is None:
            os.link(temporary, path)
        else:
            current = _lstat_regular(path)
            if current is None or not _same_file(current, previous_handle.stat()):
                raise RuntimeError("validation report changed before update")
            os.replace(temporary, path)
            temporary = None
        published = _lstat_regular(path)
        if published is None or not _same_file(published, handle.stat()):
            raise RuntimeError("validation report changed while saving")
        if temporary is not None:
            temporary.unlink(missing_ok=True)
            temporary = None
        return handle
    except BaseException:
        if handle is not None:
            handle.close()
        elif stream is not None:
            stream.close()
        raise
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def _lock_candidates(directory):
    try:
        with os.scandir(directory) as entries:
            names = sorted(entry.name for entry in entries if entry.name.endswith(".json.lock"))
    except OSError:
        return []
    candidates = []
    for name in names:
        report_name = name[:-len(".lock")]
        match = _REPORT_NAME_RE.fullmatch(report_name)
        if match is not None:
            candidates.append((name, report_name, match.group("report_id")))
    return candidates


def _contains_nonfinite_number(value):
    pending = [value]
    while pending:
        current = pending.pop()
        if type(current) is float and not math.isfinite(current):
            return True
        if type(current) is dict:
            pending.extend(current.values())
        elif type(current) is list:
            pending.extend(current)
    return False


def _parse_report(payload, report_id):
    def reject_constant(value):
        raise ValueError(f"invalid JSON constant: {value}")

    try:
        report = json.loads(payload.decode("utf-8"), parse_constant=reject_constant)
    except (UnicodeError, ValueError, RecursionError):
        return None
    if (type(report) is not dict
            or _contains_nonfinite_number(report)
            or type(report.get("schema")) is not int or report["schema"] != 1
            or report.get("report_id") != report_id
            or report.get("status") not in ("running", "success", "failed", "interrupted")
            or type(report.get("metadata")) is not dict
            or type(report.get("steps")) is not list):
        return None
    for step in report["steps"]:
        if (type(step) is not dict
                or type(step.get("name")) is not str
                or "lane" not in step
                or (step["lane"] is not None and type(step["lane"]) is not str)
                or type(step.get("returncode")) is not int):
            return None
        for field in ("seconds", "queued_seconds"):
            value = step.get(field)
            if (type(value) is int and value < 0
                    or (type(value) is float and (not math.isfinite(value) or value < 0))
                    or type(value) not in (int, float)):
                return None
    return report


def _recover_abandoned_reports(directory):
    """Recover only owned regular summaries whose advisory lock is free."""
    for lease_name, report_name, report_id in _lock_candidates(directory):
        lease = _acquire_existing_lease(directory / lease_name)
        if lease is None:
            continue
        remove_lease = False
        try:
            if not _lease_matches(lease, report_id):
                continue
            path = directory / report_name
            try:
                os.lstat(path)
            except FileNotFoundError:
                # The creator may stop after allocating its lease and before
                # publishing the first summary. A live creator holds the lock.
                remove_lease = True
                continue
            except OSError:
                continue
            loaded = _read_regular_file(path)
            if loaded is None:
                continue
            payload, report_handle = loaded
            replacement_handle = None
            try:
                report = _parse_report(payload, report_id)
                if report is None:
                    continue
                if report["status"] != "running":
                    remove_lease = True
                    continue
                report["status"] = "interrupted"
                report["termination"] = "owner-exited-without-summary"
                report.pop("seconds", None)
                replacement_handle = _save_report(path, report, report_handle)
                remove_lease = True
            finally:
                try:
                    if replacement_handle is not None:
                        replacement_handle.close()
                finally:
                    report_handle.close()
        except (OSError, RuntimeError):
            pass
        finally:
            # A read or write failure that leaves a runnable candidate keeps
            # the unlocked sidecar for the next recovery attempt.
            lease.release(unlink=remove_lease)


@contextmanager
def report_scope(root, *, base, profile="full", scope_digest=None):
    global ACTIVE_REPORT
    directory = os.environ.get("SUB2API_VALIDATION_REPORT_DIR")
    if not directory:
        yield
        return
    metadata = {"profile": profile, "image_generation": os.environ.get("SUB2API_VALIDATION_IMAGE_GENERATION"),
                "cache_generation": os.environ.get("SUB2API_VALIDATION_CACHE_GENERATION")}
    if scope_digest is not None:
        metadata["scope_digest"] = scope_digest
    metadata["dependency_cache"] = {
        "frontend_install_present": (Path(root) / "frontend/node_modules/.modules.yaml").is_file(),
        "go_module_cache_present": (Path(os.environ.get("GOMODCACHE", "/nonexistent")) / "cache/download").is_dir(),
        "go_build_cache_present": (Path(os.environ.get("GOCACHE", "/nonexistent")) / "README").is_file(),
    }
    for name, ref in (("head", "HEAD"), ("tree", "HEAD^{tree}"), ("base", base)):
        if ref:
            result = subprocess.run(["git", "rev-parse", "--verify", ref], cwd=root,
                                    text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            metadata[name] = result.stdout.strip() if result.returncode == 0 else None
    previous = ACTIVE_REPORT
    ACTIVE_REPORT = Report(directory, metadata)
    status = "failed"
    try:
        yield
        status = "success"
    except BaseException as error:
        status = "interrupted" if isinstance(error, KeyboardInterrupt) else "failed"
        raise
    finally:
        try:
            ACTIVE_REPORT.finish(status)
        finally:
            ACTIVE_REPORT = previous
