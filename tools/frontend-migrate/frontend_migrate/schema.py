"""Small JSON Schema 2020-12 validator for the repository's two durable schemas.

Supported keywords: $ref, type, const, enum, required, properties,
additionalProperties, items, uniqueItems, minItems, pattern, allOf, oneOf,
if/then/else, and boolean schemas. Unknown assertion keywords are errors so a
schema extension cannot silently weaken validation.
"""
from __future__ import annotations

import re
from pathlib import Path

from .common import MigrationError, load_json

TYPES = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}
SUPPORTED = {"$schema", "$id", "$defs", "title", "description", "$ref", "type", "const", "enum", "required", "properties", "additionalProperties", "items", "uniqueItems", "minItems", "pattern", "allOf", "oneOf", "if", "then", "else"}


def _canonical(value):
    import json
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _walk(schema, path):
    if isinstance(schema, bool):
        return
    if not isinstance(schema, dict):
        raise MigrationError(f"schema at {path} must be an object or boolean")
    unknown = set(schema) - SUPPORTED
    if unknown:
        raise MigrationError(f"unsupported schema keywords at {path}: {sorted(unknown)}")
    for key in ("properties", "$defs"):
        for name, child in schema.get(key, {}).items():
            _walk(child, f"{path}/{key}/{name}")
    for key in ("items", "additionalProperties", "if", "then", "else"):
        if key in schema:
            _walk(schema[key], f"{path}/{key}")
    for key in ("allOf", "oneOf"):
        for index, child in enumerate(schema.get(key, [])):
            _walk(child, f"{path}/{key}/{index}")


def validate(instance, schema, root_schema=None, path="$") -> list[str]:
    root_schema = schema if root_schema is None else root_schema
    if schema is True:
        return []
    if schema is False:
        return [f"{path}: value is forbidden"]
    if "$ref" in schema:
        ref = schema["$ref"]
        if not ref.startswith("#/"):
            raise MigrationError(f"external $ref is unsupported: {ref}")
        target = root_schema
        for part in ref[2:].split("/"):
            target = target[part.replace("~1", "/").replace("~0", "~")]
        return validate(instance, target, root_schema, path)
    errors = []
    kind = schema.get("type")
    if kind and (not isinstance(kind, str) or kind not in TYPES or not TYPES[kind](instance)):
        return [f"{path}: expected {kind}"]
    if "const" in schema and _canonical(instance) != _canonical(schema["const"]):
        errors.append(f"{path}: expected constant {schema['const']!r}")
    if "enum" in schema and _canonical(instance) not in {_canonical(v) for v in schema["enum"]}:
        errors.append(f"{path}: value is not in the allowed enum")
    if isinstance(instance, str) and "pattern" in schema and not re.search(schema["pattern"], instance):
        errors.append(f"{path}: string does not match {schema['pattern']!r}")
    if isinstance(instance, dict):
        for name in schema.get("required", []):
            if name not in instance:
                errors.append(f"{path}: missing required property {name!r}")
        props = schema.get("properties", {})
        for name, value in instance.items():
            if name in props:
                errors.extend(validate(value, props[name], root_schema, f"{path}.{name}"))
            elif schema.get("additionalProperties") is False:
                errors.append(f"{path}: unexpected property {name!r}")
            elif isinstance(schema.get("additionalProperties"), dict):
                errors.extend(validate(value, schema["additionalProperties"], root_schema, f"{path}.{name}"))
    if isinstance(instance, list):
        if len(instance) < schema.get("minItems", 0):
            errors.append(f"{path}: expected at least {schema['minItems']} items")
        if schema.get("uniqueItems") and len({_canonical(v) for v in instance}) != len(instance):
            errors.append(f"{path}: duplicate items are forbidden")
        if "items" in schema:
            for index, value in enumerate(instance):
                errors.extend(validate(value, schema["items"], root_schema, f"{path}[{index}]"))
    for child in schema.get("allOf", []):
        errors.extend(validate(instance, child, root_schema, path))
    if "oneOf" in schema:
        matches = [not validate(instance, child, root_schema, path) for child in schema["oneOf"]]
        if sum(matches) != 1:
            errors.append(f"{path}: expected exactly one matching alternative")
    if "if" in schema:
        branch = "then" if not validate(instance, schema["if"], root_schema, path) else "else"
        if branch in schema:
            errors.extend(validate(instance, schema[branch], root_schema, path))
    return errors


def schema_errors(instance, schema_path: Path) -> list[str]:
    schema = load_json(schema_path)
    _walk(schema, "$")
    return validate(instance, schema)


class Validator:
    def __init__(self, schema_path: Path):
        self.path = schema_path
        self.schema = load_json(schema_path)
        _walk(self.schema, "$")

    def check(self, instance) -> list[str]:
        return validate(instance, self.schema)

    def require(self, instance) -> None:
        errors = self.check(instance)
        if errors:
            raise MigrationError("; ".join(errors))
