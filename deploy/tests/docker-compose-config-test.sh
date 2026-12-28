#!/bin/sh
set -eu

repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$repo_root"

# Parse templates only. Never load a deployment's private .env or contact its
# daemon. The pinned Compose binary is provided by Dockerfile.validation.
for compose_file in \
  deploy/docker-compose.yml \
  deploy/docker-compose.local.yml \
  deploy/docker-compose.standalone.yml \
  deploy/docker-compose.dev.yml
do
  DATABASE_HOST=validation-postgres.invalid DATABASE_PASSWORD=validation-only \
    REDIS_HOST=validation-redis.invalid \
    docker-compose --env-file deploy/.env.example -f "$compose_file" config --quiet
done
printf 'docker compose configuration test passed\n'

# Password-reset origin configuration: absent must not shadow YAML, explicit
# empty must clear it, and shell/.env lists must arrive without splitting.
python3 - <<'PY'
import json
import os
from pathlib import Path
import subprocess
import tempfile

scenarios = {
    "SERVER_FRONTEND_URL_ALLOWLIST": (None, "", "https://app.example.org", "https://app.example.org,https://portal.example.org/ui"),
    "GATEWAY_OPENAI_FIRST_OUTPUT_TIMEOUT_MAX_SWITCHES": (None, "", "2", "3"),
    "GATEWAY_ALPHA_SEARCH_MAX_CONCURRENT_PER_USER": (None, "", "0", "6"),
    "GATEWAY_ALPHA_SEARCH_WAIT_TIMEOUT_SECONDS": (None, "", "1", "30"),
    "GATEWAY_OPENAI_REQUEST_FILTERED_HOSTS": (None, "", "relay-a.example.org", "relay-a.example.org,relay-b.example.org"),
}
for key, values in scenarios.items():
  assert not any(line.startswith(key + "=") for line in Path("deploy/.env.example").read_text().splitlines())
  for filename in ("docker-compose.yml", "docker-compose.local.yml", "docker-compose.standalone.yml", "docker-compose.dev.yml"):
    path = Path("deploy") / filename
    assert path.read_text().splitlines().count("      - " + key) == 1
    for source in ("shell", "dotenv"):
        for value in values:
            env = dict(os.environ, POSTGRES_PASSWORD="validation-only",
                       DATABASE_HOST="validation-postgres.invalid", DATABASE_PASSWORD="validation-only",
                       REDIS_HOST="validation-redis.invalid")
            env.pop(key, None)
            with tempfile.NamedTemporaryFile(mode="w", suffix=".env") as config:
                if value is not None:
                    if source == "shell":
                        env[key] = value
                    else:
                        config.write(f"{key}={value}\n")
                        config.flush()
                result = subprocess.run(["docker-compose", "--env-file", config.name, "-f", str(path),
                                         "config", "--format", "json"], env=env, check=True,
                                        capture_output=True, text=True)
                actual = json.loads(result.stdout)["services"]["sub2api"]["environment"].get(key)
                assert actual == value, f"{path}: {source} {value!r} rendered as {actual!r}"
print("docker compose optional frontend URL and gateway environment test passed")
PY
