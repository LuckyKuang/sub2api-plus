"""Command-line interface; run from any directory with python3 frontend_migrate/__main__.py."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .common import MigrationError, dump_json, find_root, load_json, read_text, write_new
from .contracts import codemod, extract_contracts
from .delta import apply_manifest_mappings, build_delta, validate_delta
from .dossier import build_dossier, dossier_markdown, scaffold
from .git import Git
from .inventory import build_inventory, check_inventory, inventory_markdown
from .ledger import check_ledger
from .manifest import SCHEMAS, generate_manifest, unmapped_changes, validate_manifest
from .mappings import load_registry, registry, write_registry
from .parity import parity_check


def parser() -> argparse.ArgumentParser:
    cli = argparse.ArgumentParser(prog="frontend-migrate", description="Deterministic Vue -> React migration evidence tools")
    cli.add_argument("--root", type=Path, default=Path.cwd(), help="git repository root")
    cli.add_argument("--json", action="store_true", help="print machine-readable results")
    sub = cli.add_subparsers(dest="command", required=True)

    inv = sub.add_parser("inventory", help="generate/check complete tracked frontend inventory")
    inv.add_argument("--output", type=Path)
    inv.add_argument("--check", type=Path)

    dossier = sub.add_parser("dossier", help="parse a Vue SFC into deterministic evidence")
    dossier.add_argument("--vue", required=True)
    dossier.add_argument("--output", type=Path, required=True)
    dossier.add_argument("--registry", type=Path)

    sc = sub.add_parser("scaffold", help="write an explicitly unverified React skeleton")
    sc.add_argument("--dossier", type=Path, required=True)
    sc.add_argument("--target", required=True)
    sc.add_argument("--write", action="store_true", help="actually write the scaffold (default is dry run)")

    reg = sub.add_parser("registry", help="print or initialize mapping registry")
    reg.add_argument("--write", action="store_true")

    manifest = sub.add_parser("manifest", help="validate or generate frontend-migration.json")
    manifest.add_argument("--path", type=Path)
    manifest.add_argument("--inventory", type=Path)
    manifest.add_argument("--require-complete", action="store_true")
    manifest.add_argument("--unmapped-base")
    manifest.add_argument("--unmapped-head")
    manifest.add_argument("--generate", action="store_true")
    manifest.add_argument("--plus-baseline", default="HEAD")
    manifest.add_argument("--upstream-baseline", default="HEAD")
    manifest.add_argument("--owner-task", default="1.1")
    manifest.add_argument("--target-root", default="frontend-react")

    delta = sub.add_parser("delta", help="classify/validate a trusted upstream Git pair")
    delta.add_argument("--base")
    delta.add_argument("--head")
    delta.add_argument("--repository", default="Wei-Shaw/sub2api")
    delta.add_argument("--output", type=Path)
    delta.add_argument("--path", type=Path)
    delta.add_argument("--manifest", type=Path)
    delta.add_argument("--require-complete", action="store_true")
    delta.add_argument("--overwrite", action="store_true")

    parity = sub.add_parser("parity", help="compare static route/API/i18n/storage contracts")
    parity.add_argument("--manifest", required=True, type=Path)
    parity.add_argument("--vue-prefix", default="frontend")
    parity.add_argument("--react-prefix", default="frontend-react")
    parity.add_argument("--require-complete", action="store_true")
    parity.add_argument("--output", type=Path)

    led = sub.add_parser("ledger", help="check durable ledger against manifest and optional local mirror")
    led.add_argument("--ledger", required=True, type=Path)
    led.add_argument("--manifest", required=True, type=Path)
    led.add_argument("--mirror", type=Path)
    led.add_argument("--require-complete", action="store_true")

    contract = sub.add_parser("contract", help="extract deterministic contract evidence")
    contract.add_argument("path")
    contract.add_argument("--write-target")
    return cli


def _output(value, as_json: bool):
    print(dump_json(value) if as_json else json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True))


def run(args) -> int:
    root = find_root(args.root)
    if args.command == "inventory":
        if args.check:
            errors = check_inventory(root, args.check)
            _output({"ok": not errors, "errors": errors}, args.json)
            return bool(errors)
        data = build_inventory(root)
        if args.output:
            write_new(args.output / "generated.json", dump_json(data))
            for name, content in inventory_markdown(data).items():
                write_new(args.output / name, content)
        _output({"ok": True, "summary": data["summary"]}, args.json)
        return 0
    if args.command == "dossier":
        data = build_dossier(root, args.vue, load_registry(args.registry))
        if args.output.suffix == ".md":
            write_new(args.output, dossier_markdown(data))
        else:
            write_new(args.output, dump_json(data))
        _output({"ok": True, "input": args.vue, "blockers": data["blockers"], "status": data["status"]}, args.json)
        return 1 if data["blockers"] else 0
    if args.command == "scaffold":
        data = scaffold(load_json(args.dossier), root, args.target)
        if args.write:
            for path, content in data.items():
                write_new(root / path, content)
        _output({"ok": True, "written": args.write, "files": sorted(data), "status": "unverified"}, args.json)
        return 0
    if args.command == "registry":
        paths = write_registry(root) if args.write else []
        _output({"ok": True, "files": paths, "registry": registry()}, args.json)
        return 0
    if args.command == "manifest":
        if args.generate:
            data = generate_manifest(root, args.plus_baseline, args.upstream_baseline, args.owner_task, args.target_root)
            if args.path:
                write_new(args.path, dump_json(data))
            _output({"ok": True, "entries": len(data["entries"])}, args.json)
            return 0
        path = args.path or root / "frontend-migration.json"
        data = load_json(path)
        errors = validate_manifest(root, data, require_complete=args.require_complete,
                                   historical_paths=load_json(args.inventory)["paths"] if args.inventory else None)
        if args.unmapped_base or args.unmapped_head:
            if not (args.unmapped_base and args.unmapped_head):
                raise MigrationError("--unmapped-base and --unmapped-head must be supplied together")
            errors += unmapped_changes(root, data, args.unmapped_base, args.unmapped_head)
        _output({"ok": not errors, "errors": errors}, args.json)
        return bool(errors)
    if args.command == "delta":
        path = args.path
        if path:
            data = load_json(path)
            errors = validate_delta(root, data, base=args.base, head=args.head, repository=args.repository, require_complete=args.require_complete)
            _output({"ok": not errors, "files": len(data.get("files", [])), "errors": errors}, args.json)
            return bool(errors)
        if not (args.base and args.head):
            raise MigrationError("delta generation requires --base and --head")
        data = build_delta(root, args.base, args.head, args.repository)
        if args.manifest:
            data = apply_manifest_mappings(data, load_json(args.manifest))
        if args.output:
            write_new(args.output, dump_json(data))
        _output(data, True)
        return 0
    if args.command == "parity":
        result = parity_check(root, args.manifest, vue_prefix=args.vue_prefix, react_prefix=args.react_prefix,
                              require_complete=args.require_complete)
        if args.output:
            write_new(args.output, dump_json(result))
        _output(result, True)
        return bool(result["errors"])
    if args.command == "ledger":
        errors = check_ledger(root, args.ledger, load_json(args.manifest), mirror_path=args.mirror,
                              require_complete=args.require_complete)
        _output({"ok": not errors, "errors": errors}, args.json)
        return bool(errors)
    if args.command == "contract":
        text = read_text(root, args.path)
        if args.write_target:
            result = codemod(root, args.path, args.write_target)
            write_new(root / args.write_target, result.pop("content"))
            result["written"] = args.write_target
        else:
            result = extract_contracts(text, args.path)
        _output(result, True)
        return 0
    raise MigrationError(f"unknown command: {args.command}")


def main(argv=None) -> int:
    args = parser().parse_args(argv)
    try:
        return run(args)
    except (MigrationError, OSError, UnicodeError, KeyError, TypeError) as exc:
        print(f"frontend-migrate: error: {exc}", file=sys.stderr)
        return 2


def wrapper_main(command: str, argv: list[str]) -> int:
    global_args: list[str] = []
    remaining: list[str] = []
    index = 0
    while index < len(argv):
        arg = argv[index]
        if arg == "--root" and index + 1 < len(argv):
            global_args.extend((arg, argv[index + 1]))
            index += 2
        elif arg.startswith("--root=") or arg == "--json":
            global_args.append(arg)
            index += 1
        else:
            remaining.append(arg)
            index += 1
    return main([*global_args, command, *remaining])
