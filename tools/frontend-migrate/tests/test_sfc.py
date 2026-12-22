"""SFC success, malformed-input, boundary, and extraction scenarios."""

import unittest

from frontend_migrate.sfc import extract, parse_sfc, resolve_import


class SfcTests(unittest.TestCase):
    def test_accepts_options_setup_scoped_styles_and_comments(self):
        source = """<!-- header --><template><section><img src="x"><BaseDialog /></section></template>
<script lang="ts">export default { methods: { save() {} } };</script>
<script setup>import { ref } from 'vue'; const n = ref(1);</script>
<style scoped>.a { color: red; }</style>"""
        parsed = parse_sfc("frontend/src/views/A.vue", source)
        self.assertTrue(parsed.valid, parsed.errors)
        self.assertEqual([b.name for b in parsed.blocks], ["template", "script", "script setup", "style"])
        self.assertEqual(parsed.styles[0].attrs, {"scoped": ""})
        self.assertEqual(parsed.unknowns, [])

    def test_diagnoses_unclosed_duplicate_unexpected_and_mismatched_sfc_input(self):
        cases = [
            ("<template><div></template>", "unclosed"),
            ("<template><div></span></template>", "mismatched"),
            ("<script></script><script></script><template />", "duplicate script"),
            ('<script setup></script><script setup></script><template><div /></template>', "duplicate script setup"),
            ("<template><div /></template>outside", "content outside"),
            ("plain text", "no SFC blocks"),
            ("<template><div title='x></template>", "unexpected"),
            ("<!-- unterminated", "unterminated HTML comment"),
        ]
        for source, expected in cases:
            with self.subTest(expected=expected):
                parsed = parse_sfc("frontend/src/A.vue", source)
                self.assertFalse(parsed.valid)
                self.assertTrue(any(expected in error for error in parsed.errors), parsed.errors)

    def test_empty_boundary_and_unknown_top_level_blocks(self):
        self.assertTrue(parse_sfc("frontend/src/Empty.vue", "").valid)
        unknown = parse_sfc("frontend/src/A.vue", "<template><div /></template><docs><p>hi</p></docs>")
        self.assertTrue(unknown.valid)
        self.assertIn("unrecognized top-level block: docs", unknown.unknowns)

    def test_extracts_behavior_evidence_and_surfaces_dynamic_unknowns(self):
        source = """<template><BaseDialog v-tooltip @click.stop="go" v-permission="'keys.read'">
{{ label }}<i18n-t keypath="keys.title" /></template>
<script setup>
import { ref, onMounted } from 'vue';
import { useAuth } from '@/stores/auth';
import api from '@/api/keys';
import keys from '@/locales/en/keys';
const n = ref(0); const local = localStorage.getItem('columns');
window.open('/help'); setTimeout(go, 10); const ws = new WebSocket('/ws');
$emit('ready', n); const value = $t(dynamicKey); const other = localStorage.getItem(dynamicStorage);
</script>"""
        findings = extract(parse_sfc("frontend/src/views/KeysView.vue", source), ["frontend/KeysView.spec.ts"])
        for key, expected in (("components", "BaseDialog"), ("storage", "columns"),
                              ("permissions", "keys.read"), ("timers", "setTimeout"),
                              ("realtime", "WebSocket"), ("lifecycle", "onMounted"),
                              ("directives", "tooltip")):
            self.assertIn(expected, findings[key], key)
        self.assertIn("frontend/src/stores/auth", findings["imports"][1]["resolved"])
        self.assertIn("keys.title", findings["i18n"])
        self.assertEqual(findings["events"], [{"name": "click", "modifiers": ["stop"]},
                                               {"name": "ready", "modifiers": []}])
        self.assertTrue(any("Dynamic i18n" in value for value in findings["unknowns"]))
        self.assertTrue(any("Dynamic storage" in value for value in findings["unknowns"]))

    def test_resolve_import_alias_relative_external_and_parent_boundary(self):
        self.assertEqual(resolve_import("@/api/keys", "frontend/src/views/A.vue"), "frontend/src/api/keys")
        self.assertEqual(resolve_import("../utils/a.ts", "frontend/src/views/A.vue"), "frontend/src/utils/a.ts")
        self.assertEqual(resolve_import("vue", "frontend/src/views/A.vue"), "vue")
        self.assertEqual(resolve_import("../../outside", "frontend/src/views/A.vue"), "frontend/outside.ts")
