"""Conservative Vue SFC parser and static behavior extractor.

This is not a JavaScript parser. Findings are lexical evidence and unknowns are
reported explicitly rather than claiming semantic correctness.
"""
from __future__ import annotations

import posixpath
import re
from dataclasses import dataclass, field

from .common import unique

BLOCK_NAMES = ("template", "script", "script setup", "style")
VOID_ELEMENTS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
OPENING_RE = re.compile(r"<([A-Za-z][\w-]*)(?:\s+(?:[^<>\"']|\"[^\"]*\"|'[^']*')*)?>")


@dataclass
class Block:
    name: str
    content: str
    attrs: dict[str, str] = field(default_factory=dict)


@dataclass
class SFC:
    path: str
    source: str
    blocks: list[Block] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    unknowns: list[str] = field(default_factory=list)

    @property
    def scripts(self) -> list[Block]:
        return [b for b in self.blocks if b.name.startswith("script")]

    @property
    def template(self) -> str:
        return "\n".join(b.content for b in self.blocks if b.name == "template")

    @property
    def script(self) -> str:
        return "\n".join(b.content for b in self.scripts)

    @property
    def styles(self) -> list[Block]:
        return [b for b in self.blocks if b.name == "style"]

    @property
    def valid(self) -> bool:
        return not self.errors


def _tag_end(text: str, start: int) -> int:
    quote = None
    index = start
    while index < len(text):
        char = text[index]
        if quote:
            if char == "\\":
                index += 2
                continue
            if char == quote:
                quote = None
        elif char in "'\"`":
            quote = char
        elif char == ">":
            return index
        index += 1
    return -1


def _close_tag(text: str, start: int, name: str) -> int:
    pattern = re.compile(r"<!--[\s\S]*?-->|</\s*" + re.escape(name) + r"\s*>")
    match = pattern.search(text, start)
    return match.start() if match else -1


def _attributes(raw: str) -> dict[str, str]:
    attrs = {}
    for match in re.finditer(r"([:@\w.-]+)(?:\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|([^\s>]+)))?", raw):
        attrs[match.group(1)] = next((g for g in match.groups()[1:] if g is not None), "")
    return attrs


def _template_errors(content: str) -> list[str]:
    """Check HTML nesting inside a template while treating attributes as opaque."""
    errors = []
    stack = []
    index = 0
    while index < len(content):
        angle = content.find("<", index)
        if angle < 0:
            break
        if content.startswith("<!--", angle):
            end = content.find("-->", angle + 4)
            if end < 0:
                errors.append("unterminated HTML comment in template")
                break
            index = end + 3
            continue
        closing = re.match(r"</\s*([A-Za-z][\w-]*)\s*>", content[angle:])
        if closing:
            name = closing.group(1)
            if not stack or stack[-1] != name:
                errors.append(f"mismatched closing </{name}> in template")
            else:
                stack.pop()
            index = angle + closing.end()
            continue
        opening = OPENING_RE.match(content, angle)
        if not opening:
            errors.append(f"unexpected '<' in template at offset {angle}")
            index = angle + 1
            continue
        raw = opening.group(0)
        name = opening.group(1)
        if not raw.endswith("/>") and name not in VOID_ELEMENTS:
            stack.append(name)
        index = opening.end()
    if stack:
        errors.append("unclosed template element(s): " + ", ".join(stack))
    return errors


def parse_sfc(path: str, source: str) -> SFC:
    sfc = SFC(path, source)
    opening = OPENING_RE
    index = 0
    while index < len(source):
        angle = source.find("<", index)
        if angle < 0:
            break
        text = source[angle:]
        if text.startswith("<!--"):
            end = source.find("-->", angle + 4)
            if end < 0:
                sfc.errors.append("unterminated HTML comment")
                break
            index = end + 3
            continue
        match = opening.match(source, angle)
        if not match:
            if text.startswith(("<!", "<?")):
                end = _tag_end(source, angle + 2)
                if end < 0:
                    sfc.errors.append(f"unterminated declaration at offset {angle}")
                    break
                index = end + 1
                continue
            sfc.errors.append(f"unexpected '<' at offset {angle}")
            index = angle + 1
            continue
        raw = match.group(0)
        name = match.group(1)
        end = _tag_end(source, angle + 1)
        if end != match.end() - 1:
            sfc.errors.append(f"unterminated opening tag at offset {angle}")
            break
        content_start = match.end()
        # Script bodies are opaque, including comment markers and literal </script> in strings.
        if name in ("script", "style"):
            close = re.search(r"</\s*" + name + r"\s*>", source[content_start:])
        else:
            close = re.search(r"</\s*" + re.escape(name) + r"\s*>", source[content_start:])
        if not close:
            sfc.errors.append(f"unclosed <{name}> block at offset {angle}")
            break
        content = source[content_start:content_start + close.start()]
        kind = name
        if name == "script" and re.search(r"\bsetup\b", raw[:raw.rfind(">")]):
            kind = "script setup"
        if kind not in BLOCK_NAMES:
            sfc.unknowns.append(f"unrecognized top-level block: {name}")
        else:
            attrs = _attributes(raw[1 + len(name):raw.rfind(">")])
            sfc.blocks.append(Block(kind, content, attrs))
            if kind == "template":
                sfc.errors.extend(_template_errors(content))
        index = content_start + close.end()
        if index == len(source):
            break
        remainder = source[index:]
        if remainder.strip() and not re.match(r"\s*(?:<!--.*?-->\s*)*<", remainder, re.S):
            # Only reject substantive text outside blocks; bare closing/unknown tags
            # are still diagnosed by the next iteration.
            stripped = re.sub(r"<!--.*?-->", "", remainder, flags=re.S).strip()
            if stripped:
                sfc.errors.append(f"content outside SFC blocks at offset {index}")
                break
    if not sfc.blocks and source.strip():
        sfc.errors.append("no SFC blocks found")
    for kind in ("template", "script setup", "script"):
        if not any(b.name == kind for b in sfc.blocks) and sfc.valid:
            sfc.unknowns.append(f"missing optional {kind} block")
    if sum(b.name == "script setup" for b in sfc.blocks) > 1:
        sfc.errors.append("duplicate script setup block")
    if sum(b.name == "script" for b in sfc.blocks) > 1:
        sfc.errors.append("duplicate script block")
    return sfc


def resolve_import(source: str, importer: str) -> str:
    if source.startswith("@/"):
        return "frontend/src/" + source[2:]
    if source.startswith("."):
        base = posixpath.normpath(posixpath.join(posixpath.dirname(importer), source))
    elif source.startswith("frontend/"):
        base = posixpath.normpath(source)
    else:
        return source
    for candidate in (base, *(base + ext for ext in (".ts", ".tsx", ".js", ".vue", ".json", "/index.ts", "/index.vue"))):
        if posixpath.splitext(candidate)[1]:
            return candidate
    return base


def _strings(pattern: str, text: str) -> list[str]:
    return re.findall(r"(?<![\w$])(?:" + pattern + r")\s*\(\s*['\"]([^'\"\n]+)['\"]", text)


def _bracket_values(text: str, markers: list[str]) -> list[str]:
    values = []
    for marker in markers:
        for match in re.finditer(re.escape(marker) + r"\s*\(\s*['\"]([^'\"]+)['\"]", text):
            values.append(match.group(1))
        for match in re.finditer(re.escape(marker) + r"\s*\[\s*['\"]([^'\"]+)['\"]\s*\]", text):
            values.append(match.group(1))
    return values


def extract(sfc: SFC, tests: list[str] | None = None) -> dict:
    script, template = sfc.script, sfc.template
    imports = []
    for match in re.finditer(
        r"\b(?:import|export)\s+([^;]+?)\s+from\s*['\"]([^'\"]+)['\"]|\bimport\s*\(\s*['\"]([^'\"]+)['\"]\s*\)|\bimport\s*['\"]([^'\"]+)['\"]",
        script,
    ):
        binding, source, dynamic, side_effect = match.groups()
        specifier = source or dynamic or side_effect
        names = []
        if binding:
            if "{" in binding:
                names.extend(re.findall(r"\b(\w+)\s*(?:,|$)", binding.split("{", 1)[1].rsplit("}", 1)[0]))
            default = binding.split("{", 1)[0].split(",", 1)[0].strip()
            if default and default != "*":
                names.append(default)
            names.extend(re.findall(r"\*\s+as\s+(\w+)", binding))
        imports.append({"binding": binding.strip(), "names": unique(names),
                        "source": specifier, "resolved": resolve_import(specifier, sfc.path)})
    components = []
    for row in imports:
        if any(token in row["resolved"] for token in ("/components/", "/features/")) or row["source"].endswith(".vue"):
            components.extend(name for name in row["names"] if name[:1].isupper())
    for match in re.finditer(r"<([A-Z][\w]*(?:\.[\w]+)?)\b", template):
        components.append(match.group(1))
    components.extend(re.findall(r"\b(?:resolveComponent|defineComponent)\s*\(\s*['\"]([^'\"]+)['\"]", script))
    components.extend(re.findall(r"\bcomponents\s*:\s*\{([^}]+)\}", script))
    api = [r["resolved"] for r in imports if "/api" in r["resolved"] or r["source"].startswith("@/api")]
    api += re.findall(r"\b(?:fetch|axios\.(?:get|post|put|patch|delete|request)|apiRequest)\s*\(\s*['\"]([^'\"]+)['\"]", script + template)
    i18n = _strings(r"(?:\$?t|tc|te|tm|useI18n)\b", script + template)
    i18n += re.findall(r"\bkeypath\s*=\s*['\"]([^'\"]+)['\"]", template)
    i18n += re.findall(r"\bv-t\s*=\s*['\"]([^'\"]+)['\"]", template)
    i18n = list(dict.fromkeys(i18n))
    # Message IDs used by <i18n-t> are path-qualified by the component locale file.
    locale_imports = [r["resolved"] for r in imports if "/locales/" in r["resolved"] or "/i18n" in r["resolved"]]
    storage = _bracket_values(script + template, ["localStorage.getItem", "localStorage.setItem", "localStorage.removeItem", "sessionStorage.getItem", "sessionStorage.setItem", "sessionStorage.removeItem", "useLocalStorage", "useStorage"])
    storage += _bracket_values(script, ["storage.get", "storage.set", "storage.remove"])
    browser = unique(re.findall(r"\b(window|document|navigator|localStorage|sessionStorage|indexedDB|caches|location|history)\b", script + template))
    browser_methods = _bracket_values(script + template, ["window.open", "document.querySelector", "document.getElementById", "navigator.clipboard.writeText", "navigator.clipboard.readText"])
    timers = unique(re.findall(r"\b(setTimeout|setInterval|clearTimeout|clearInterval|requestAnimationFrame|cancelAnimationFrame)\b", script + template))
    realtime = unique(re.findall(r"\b(WebSocket|EventSource|SSE|useWebSocket|useEventSource|ReadableStream)\b", script + template))
    state = unique(re.findall(r"\b(ref|reactive|shallowRef|shallowReactive|computed|defineStore|createStore|defineModel|useRoute|useRouter|provide|inject|defineProps|defineEmits)\b", script))
    lifecycle = unique(re.findall(r"\b(onMounted|onUnmounted|onBeforeMount|onBeforeUnmount|onActivated|onDeactivated|onUpdated|onBeforeUpdate|onErrorCaptured)\b", script))
    events = []
    for match in re.finditer(r"@([\w:-]+)(?:\.([\w.-]+))?", template):
        events.append({"name": match.group(1), "modifiers": match.group(2).split(".") if match.group(2) else []})
    events.extend({"name": name, "modifiers": []} for name in unique(re.findall(r"\$emit\s*\(\s*['\"]([^'\"]+)['\"]", script)))
    directives = unique(re.findall(r"\bv-([\w-]+)\b", template))
    routes = [r["resolved"] for r in imports if "/router" in r["resolved"] or "/routes" in r["resolved"]]
    routes += re.findall(r"\bdefinePage\s*\(\s*\{[\s\S]*?path\s*:\s*['\"]([^'\"]+)['\"]", script)
    permissions = unique(re.findall(r"\b(?:hasPermission|checkPermission|canAccess|permissions?)\s*[.([]\s*['\"]([^'\"]+)['\"]", script + template))
    permissions += re.findall(r"\bv-permission\s*=\s*['\"]{1,2}([^'\"]+)", template)
    return {
        "blocks": [{"name": b.name, "attrs": b.attrs, "content": b.content} for b in sfc.blocks],
        "imports": imports, "components": unique(components), "api": unique(api),
        "i18n": i18n, "localeModules": unique(locale_imports), "storage": unique(storage),
        "browserApis": browser, "browserOperations": unique(browser_methods),
        "timers": timers, "realtime": realtime, "state": state, "lifecycle": lifecycle,
        "events": events, "tests": unique(tests or []), "directives": directives,
        "routeImports": unique(routes), "routePaths": unique(routes), "permissions": permissions,
        "errors": sfc.errors, "unknowns": unique(sfc.unknowns + (
            ["Dynamic/template expressions require human review"] if re.search(r"v-if|v-for|v-model|v-bind|{{", template) else []
        ) + (
            ["Dynamic i18n keys are not statically enumerable"] if re.search(r"\$?t\s*\(\s*[^'\"\s)]", script + template) else []
        ) + (
            ["Dynamic storage keys are not statically enumerable"] if re.search(r"(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\s*\(\s*[^'\"\s)]", script + template) else []
        )),
    }
