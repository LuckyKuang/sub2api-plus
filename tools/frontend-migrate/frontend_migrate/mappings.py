"""Approved Vue -> React mapping registries; unknown mappings block migration."""
from __future__ import annotations

import json
import re
from pathlib import Path

from .common import MigrationError

REGISTRY_VERSION = 1

COMPONENTS = {
    "BaseDialog": {"target": "shared/Dialog", "kind": "mapped"},
    "DataTable": {"target": "shared/DataTable", "kind": "mapped"},
    "Select": {"target": "shared/Select", "kind": "mapped"},
    "SearchableSelect": {"target": "shared/SearchableSelect", "kind": "mapped"},
    "DateTimePicker": {"target": "shared/DateTimePicker", "kind": "mapped"},
    "Toast": {"target": "runtime/toast", "kind": "mapped"},
    "ConfirmDialog": {"target": "shared/ConfirmDialog", "kind": "mapped"},
    "ActionMenu": {"target": "shared/ActionMenu", "kind": "mapped"},
    "Pagination": {"target": "shared/Pagination", "kind": "mapped"},
    "BaseButton": {"target": "shared/Button", "kind": "mapped"},
    "BaseInput": {"target": "shared/Input", "kind": "mapped"},
    "RouterView": {"target": "react-router/Outlet", "kind": "mapped"},
    "RouterLink": {"target": "react-router/Link", "kind": "mapped"},
    "Transition": {"target": "runtime/transition", "kind": "custom"},
    "TransitionGroup": {"target": "runtime/transition-group", "kind": "custom"},
    "KeepAlive": {"target": "runtime/keep-alive", "kind": "custom"},
    "Teleport": {"target": "runtime/portal", "kind": "mapped"},
    "Suspense": {"target": "react/Suspense", "kind": "mapped"},
}
DIRECTIVES = {
    "loading": {"target": "shared/loading-state", "kind": "mapped"},
    "tooltip": {"target": "shared/Tooltip", "kind": "mapped"},
    "click-outside": {"target": "runtime/useClickOutside", "kind": "mapped"},
    "permission": {"target": "runtime/permissionGuard", "kind": "mapped"},
    "focus": {"target": "runtime/useFocus", "kind": "custom"},
    "if": {"target": "React conditional rendering", "kind": "custom"},
    "else-if": {"target": "React conditional rendering", "kind": "custom"},
    "else": {"target": "React conditional rendering", "kind": "custom"},
    "for": {"target": "React list rendering", "kind": "custom"},
    "show": {"target": "React conditional rendering", "kind": "custom"},
    "model": {"target": "controlled React input", "kind": "custom"},
    "bind": {"target": "React props", "kind": "mapped"},
    "on": {"target": "React event props", "kind": "mapped"},
    "text": {"target": "React text child", "kind": "mapped"},
    "html": {"target": "sanitized HTML adapter", "kind": "custom"},
    "slot": {"target": "React slots/children", "kind": "custom"},
    "memo": {"target": "React.memo", "kind": "mapped"},
    "once": {"target": "one-time effect cleanup", "kind": "custom"},
    "cloak": {"target": "remove v-cloak hydration styles", "kind": "mapped"},
}
COMPOSABLES = {
    "useApi": {"target": "runtime/useQuery", "kind": "custom"},
    "useToast": {"target": "runtime/toast", "kind": "mapped"},
    "useLocalStorage": {"target": "runtime/usePersistentState", "kind": "custom"},
    "useWebSocket": {"target": "runtime/useRealtime", "kind": "custom"},
    "useDebounceFn": {"target": "runtime/useDebouncedCallback", "kind": "custom"},
}
STORES = {
    "auth": {"target": "runtime/authStore", "kind": "custom"},
    "user": {"target": "runtime/authStore", "kind": "custom"},
    "app": {"target": "runtime/appStore", "kind": "custom"},
    "theme": {"target": "runtime/themeStore", "kind": "custom"},
    "settings": {"target": "runtime/settingsStore", "kind": "custom"},
}


def kebab(name: str) -> str:
    name = name.replace(".", "-")
    name = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1-\2", name)
    return re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", name).replace("_", "-").lower()


def normalize(name: str) -> str:
    base = name.rsplit("/", 1)[-1]
    return base[:-4] if base.endswith(".vue") else base


def registry() -> dict:
    return {"version": REGISTRY_VERSION,
            "components": COMPONENTS, "directives": DIRECTIVES,
            "composables": COMPOSABLES, "stores": STORES}


def write_registry(root: Path) -> list[str]:
    output = Path(root) / "tools/frontend-migrate/registry.json"
    if output.exists():
        raise MigrationError(f"refusing to overwrite {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(registry(), indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return [str(output)]


def load_registry(path: Path | None = None) -> dict:
    if path is None:
        return registry()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise MigrationError(f"invalid registry {path}: {exc}") from exc
    if data.get("version") != REGISTRY_VERSION or not isinstance(data.get("components"), dict):
        raise MigrationError(f"unsupported or corrupt registry: {path}")
    for key in ("components", "directives", "composables", "stores"):
        if not isinstance(data.get(key), dict):
            raise MigrationError(f"registry missing {key}")
    return data


def map_items(items: list[str], kind: str, mappings: dict | None = None) -> list[dict]:
    table = (mappings or registry())[kind]
    by_name = {kebab(normalize(name)): entry for name, entry in table.items()}
    result = []
    for item in dict.fromkeys(items):
        candidates = (item, normalize(item), kebab(item), kebab(normalize(item)))
        entry = next((table[name] for name in candidates if name in table), None)
        if entry is None:
            entry = by_name.get(kebab(normalize(item)))
        result.append({"input": item, "target": entry.get("target") if entry else None,
                       "kind": entry.get("kind", "blocked") if entry else "blocked"})
    return result
