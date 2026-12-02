"""Own disposable PostgreSQL and Redis for WSL2 integration validation."""

from __future__ import annotations

from contextlib import contextmanager, ExitStack
import os
from pathlib import Path
import secrets
import subprocess
import time

import validation_runtime as runtime


POSTGRES_IMAGE = "postgres@sha256:1018733457011bf88d81db98cf43aac6d5150afc18787dbe204771fedf80ff95"
REDIS_IMAGE = "redis@sha256:7958cfbb9d152f87dadfbc89f1b0b15938f0b81ff8982feb327476f4911935c3"


@contextmanager
def wsl_integration_fixtures(selected: runtime.Runtime, *, root: Path, needed: bool):
    explicit = (*runtime.INTEGRATION_ENV_NAMES, "SUB2API_VALIDATION_DOCKER_NETWORK",
                "SUB2API_VALIDATION_WSL_NETWORK")
    if not needed or selected.name != "wsl2-docker" or any(os.environ.get(key) for key in explicit):
        yield
        return

    network = f"{runtime.FIXTURE_LABEL_KEY}-{secrets.token_hex(8)}"
    password = secrets.token_urlsafe(24)
    engine = runtime.engine_command(selected)

    def docker(*args: str, env: dict[str, str] | None = None, required: bool = True) -> bool:
        result = subprocess.run([*engine, *args], cwd=root, env=env, check=False,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if result.returncode and required:
            detail = (runtime.decode_output(result.stdout) or "").strip().replace(password, "<redacted>")
            raise runtime.ValidationRuntimeError(f"WSL integration fixture {args[0]} failed: {detail[-1000:]}")
        return result.returncode == 0

    print("Preparing disposable PostgreSQL and Redis for WSL integration tests", flush=True)
    with ExitStack() as resources:
        # The label is what lets a later run reclaim these after a hard kill:
        # they exist outside the one-shot container, so nothing else removes them.
        docker("network", "create", "--label", f"{runtime.FIXTURE_LABEL_KEY}={network}", network)
        resources.callback(docker, "network", "rm", network)

        def start(alias: str, image: str, options: tuple[str, ...] = (),
                  env: dict[str, str] | None = None) -> str:
            name = f"{network}-{alias}"
            docker("create", "--label", f"{runtime.FIXTURE_LABEL_KEY}={network}",
                   "--name", name, "--network", network, "--network-alias", alias,
                   *options, image, env=env)
            resources.callback(docker, "rm", "-f", "-v", name)
            docker("start", name)
            return name

        pg_env = dict(os.environ, POSTGRES_PASSWORD=password)
        entries = [entry for entry in pg_env.get("WSLENV", "").split(":")
                   if entry and entry.split("/", 1)[0] != "POSTGRES_PASSWORD"]
        pg_env["WSLENV"] = ":".join([*entries, "POSTGRES_PASSWORD/u"])
        postgres = start("postgres", POSTGRES_IMAGE, (
            "--env", "POSTGRES_USER=validation", "--env", "POSTGRES_PASSWORD",
            "--env", "POSTGRES_DB=sub2api_fixture",
        ), env=pg_env)
        redis = start("redis", REDIS_IMAGE)
        audit_redis = start("prompt-redis", REDIS_IMAGE)
        for _ in range(30):
            if docker("exec", postgres, "pg_isready", "-h", "127.0.0.1", "-U", "validation",
                      "-d", "sub2api_fixture", required=False):
                break
            time.sleep(1)
        else:
            raise runtime.ValidationRuntimeError("WSL integration fixture PostgreSQL did not become ready")
        docker("exec", postgres, "createdb", "-U", "validation", "prompt_audit_fixture")
        for container in (redis, audit_redis):
            docker("exec", container, "redis-cli", "ping")

        dsn = f"postgres://validation:{password}@postgres:5432/"
        env = {
            "SUB2API_VALIDATION_DOCKER_NETWORK": network,
            "SUB2API_TEST_POSTGRES_DSN": f"{dsn}sub2api_fixture?sslmode=disable",
            "SUB2API_TEST_REDIS_ADDR": "redis:6379",
            "SUB2API_TEST_REDIS_DB": "1",
            "PROMPT_AUDIT_TEST_POSTGRES_DSN": f"{dsn}prompt_audit_fixture?sslmode=disable",
            "PROMPT_AUDIT_TEST_REDIS_ADDR": "prompt-redis:6379",
            "PROMPT_AUDIT_TEST_REDIS_DB": "1",
        }
        previous = {key: os.environ.get(key) for key in (*env, "WSLENV")}
        try:
            os.environ.update(env)
            runtime.configure_wsl_environment()
            yield
        finally:
            for key, value in previous.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value
