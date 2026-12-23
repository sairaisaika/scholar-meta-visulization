"""Navigation acceptance for tools/wiki.py: real questions and isolated drift/fallback fixtures.

Run from the repository root: python -m unittest discover -s tools -p test_wiki_route.py
No application execution or external requests.
"""
import json
import contextlib
import io
from pathlib import Path
import tempfile
import unittest

import wiki as precise
from unittest.mock import patch
import re


def fixture_manifest(**route):
    """Smallest schema 2 manifest the helper accepts; the score floor is off so only location and drift are under test."""
    row = {'id': 'port', 'title': 'Port', 'kind': 'behavior', 'boundary': 'navigation only',
           'evidence': {'implementation': 'implemented'},
           'sources': [{'id': 'port', 'role': 'declaration', 'reason': 'fixture declaration',
                        'path': 'ports.ts', 'needle': 'export interface Port'}],
           'docs': []}
    row.update(route)
    return {'schema_version': 2, 'project': 'fixture', 'quality': {'min_structural_score': 0}, 'routes': [row]}


class WikiRouteAcceptance(unittest.TestCase):
    def test_real_engineering_questions(self):
        root = Path(__file__).resolve().parents[1]
        manifest = precise.load(root)
        questions = {
            '换一个文献源，不支持全量计数怎么办': 'external-source',
            '公共接口的客户端错误应该怎样保留': 'public-api',
            '要替换数据库接口和缓存接口': 'host-ports',
            '修改模型贡献的交换包': 'tagger-contribution',
            '修改标签裁决和审核规则': 'ledger-policy',
            '为什么账本应用后标签漏项': 'ledger-integration',
            '修改标签归一后如何迁移': 'tag-normalization',
            '设置接口的热更新': 'settings-contract',
            '破坏性变更和包导出': 'compatibility',
            '外部请求重试和预算': 'external-transport',
        }
        for question, expected in questions.items():
            with self.subTest(question=question):
                hits = precise.rank(question, manifest['routes'])
                self.assertTrue(hits)
                self.assertEqual(hits[0]['id'], expected)
                resolved = precise.resolve_route(root, hits[0], manifest['schema_version'])
                self.assertTrue(resolved['locations'])

    def test_schema_two_quality_navigation_and_diagram_counts(self):
        root = Path(__file__).resolve().parents[1]
        manifest = precise.load(root)
        self.assertEqual(manifest['schema_version'], 2)
        self.assertTrue(precise.audit(root, manifest)['ready'])
        self.assertFalse(precise.is_stale(root, precise.snapshot(root, manifest)))
        report = precise.evaluate(root, manifest, precise.read_json(root / 'docs/wiki/navigation-tasks.json'))
        self.assertTrue(report['passed'])
        # 图数钉在这里；图改了以后要人工重新渲染核对，这里只查块数，不查渲染结果。
        blocks = lambda name: re.findall(r'```mermaid\n([\s\S]*?)```', (root / name).read_text(encoding='utf-8'))
        self.assertEqual(len(blocks('docs/wiki/System-views.md')), 6)
        self.assertEqual(len(blocks('docs/wiki/Outcome-synthesis.md')), 1)

    def test_compound_map_does_not_read_source_and_preserves_visibility(self):
        root = Path(__file__).resolve().parents[1]
        manifest = precise.load(root)
        with patch.object(precise, 'resolve_source', side_effect=AssertionError('Unexpected source resolution')):
            result = precise.task_outline(root, manifest, 'interface-change')
        self.assertEqual({row['id'] for row in result['surfaces']}, {'external', 'dependency', 'tagging', 'rules'})
        self.assertEqual(len(result['route_ids']), 12)
        targets = [source for row in manifest['routes'] for source in row['sources'] if source.get('edit_for')]
        self.assertEqual(len(targets), 11)
        self.assertEqual({s['id'] for s in targets if s['visibility'] == 'public'}, {'decide-write', 'exports'})

    def test_omitted_compound_surface_fails_despite_correct_rankings(self):
        root = Path(__file__).resolve().parents[1]
        manifest = precise.load(root)
        manifest['task_maps'][0]['surfaces'].pop()
        result = precise.evaluate(root, manifest, precise.read_json(root / 'docs/wiki/navigation-tasks.json'))
        self.assertEqual(result['top1']['rate'], 1)
        self.assertFalse(result['passed'])
        self.assertEqual(result['task_map_cases'][0]['missing_surfaces'], ['rules'])

    def test_moved_typescript_declaration_and_missing_or_duplicate_symbol(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / 'ports.ts'
            entry = {'path': 'ports.ts', 'needle': 'export interface ExternalEvidenceSource'}
            source.write_text('export interface ExternalEvidenceSource {}\n', encoding='utf-8')
            first = precise.resolve_source(root, entry)
            source.write_text('// inserted\n\nexport interface ExternalEvidenceSource {}\n', encoding='utf-8')
            moved = precise.resolve_source(root, entry)
            self.assertEqual((first['line'], moved['line']), (1, 3))
            self.assertNotEqual(first['sha256'], moved['sha256'])
            for text in ['// removed\n', 'export interface ExternalEvidenceSource {}\n' * 2]:
                source.write_text(text, encoding='utf-8')
                with self.assertRaisesRegex(precise.Invalid, 'Expected one source match'):
                    precise.resolve_source(root, entry)

    def test_wrong_document_anchor_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'ports.ts').write_text('export interface Port {}\n', encoding='utf-8')
            (root / 'map.md').write_text('<a id="real-port"></a>\n# Map\n', encoding='utf-8')
            good = fixture_manifest(docs=['map.md#real-port'])
            self.assertEqual(precise.resolve_route(root, good['routes'][0], 2)['locations'][0]['line'], 1)
            self.assertTrue(precise.audit(root, good)['ready'])
            bad = fixture_manifest(docs=['map.md#missing-port'])
            with self.assertRaisesRegex(precise.Invalid, 'Missing Markdown anchor'):
                precise.resolve_route(root, bad['routes'][0], 2)
            with self.assertRaisesRegex(precise.Invalid, 'Missing Markdown anchor'):
                precise.snapshot(root, bad)
            self.assertFalse(precise.audit(root, bad)['ready'])

    def test_unknown_question_has_no_guessed_location(self):
        self.assertEqual(precise.rank('unmapped_xyz', [
            {'id': 'public-api', 'title': 'HTTP', 'aliases': ['客户端错误']}
        ]), [])
        root = Path(__file__).resolve().parents[1]
        self.assertEqual(precise.query(root, precise.load(root), 'unmapped_xyz'), [])

    def test_snapshot_drift_fails_check_and_line_endings_are_portable(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'docs/wiki').mkdir(parents=True)
            source = root / 'ports.ts'
            source.write_bytes(b'export interface Port {}\r\n')
            (root / 'docs/wiki/routes.json').write_text(json.dumps(fixture_manifest()), encoding='utf-8')
            check = ['check', '--root', str(root)]
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(precise.main(check), 1)
                self.assertEqual(precise.main(['build', '--root', str(root)]), 0)
                self.assertEqual(precise.main(check), 0)
                source.write_bytes(b'export interface Port {}\n')
                self.assertEqual(precise.main(check), 0)
                source.write_bytes(b'// inserted\nexport interface Port {}\n')
                self.assertEqual(precise.main(check), 1)
                self.assertEqual(precise.main(['build', '--root', str(root)]), 0)
                (root / 'docs/wiki/route-index.md').write_text('stale\n', encoding='utf-8')
                self.assertEqual(precise.main(check), 1)


if __name__ == '__main__':
    unittest.main()
