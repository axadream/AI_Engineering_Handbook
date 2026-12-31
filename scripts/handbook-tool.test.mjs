// tools/handbook_tool.py, run on a throwaway copy of the source files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { assertInOrder } from './assert-in-order.mjs';

const tool = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'handbook_tool.py');
const python = process.platform === 'win32' ? 'py' : 'python3';
const card = (id) => `#### ${id} Title ${id}\n**Rule:** r.\n`;

// A repo with chapters C01 (the given card numbers) and C02 (one card). The tool finds
// its files relative to itself, so it is copied next to them.
function repo(t, numbers, bodies = {}) {
  const root = mkdtempSync(join(tmpdir(), 'handbook-tool-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'tools'));
  mkdirSync(join(root, 'source'));
  copyFileSync(tool, join(root, 'tools', 'handbook_tool.py'));
  const ids = numbers.map((n) => `C01-${String(n).padStart(3, '0')}`);
  const chapter = (id, cards) => {
    const text = cards.map((c) => card(c) + (bodies[Number(c.slice(-3))] ?? '')).join('\n');
    return `## ${id} Chapter\n\n${text}\n<!-- END:${id} -->\n`;
  };
  const rows = [...ids, 'C02-001'].map((id) => `| ${id} | Title ${id} | 2026-01-01 |\n`).join('');
  const bible = join(root, 'source', 'AI_Engineering_Handbook.md');
  const index = join(root, 'source', 'INDEX.md');
  writeFileSync(bible, `${chapter('C01', ids)}\n${chapter('C02', ['C02-001'])}`);
  writeFileSync(
    index,
    `## Update log\n| Version | Date | Change |\n|---|---|---|\n| v1.0 | 2026-01-01 | Created. |\n\n## Card list\n| ID | Card | Date |\n|---|---|---|\n${rows}`,
  );
  const run = (...args) =>
    spawnSync(python, [join(root, 'tools', 'handbook_tool.py'), ...args], { encoding: 'utf8' });
  const insert = (...newIds) => insertInto('C01', newIds);
  const insertInto = (chapterId, newIds, body = '') => {
    const files = newIds.map((id, i) => {
      const path = join(root, `card${i}.md`);
      writeFileSync(path, card(id) + body);
      return path;
    });
    return run('insert', '--chapter', chapterId, '--date', '2026-02-01', ...files);
  };
  const nextId = () => run('next-id', '--chapter', 'C01').stdout.trim();
  // Python writes CRLF on Windows.
  const read = () => [bible, index].map((f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  return { insert, insertInto, nextId, read };
}

const headings = (text) => [...text.matchAll(/^#### (\S+)/gm)].map((m) => m[1]);
const rowIds = (text) => [...text.matchAll(/^\| ([A-Z]\d+-\d{3}) \|/gm)].map((m) => m[1]);

test('insert fills the lowest gap and keeps ID order in the source and INDEX.md', (t) => {
  const r = repo(t, [1, 2, 4]);
  assert.equal(r.nextId(), 'C01-003');
  const result = r.insert('C01-003');
  assert.equal(result.status, 0, result.stderr);
  const [bible, index] = r.read();
  const order = ['C01-001', 'C01-002', 'C01-003', 'C01-004', 'C02-001'];
  assert.deepEqual(headings(bible), order);
  assert.deepEqual(rowIds(index), order);
  assert.equal(r.nextId(), 'C01-005');
});

test('insert appends the next ID inside its own chapter', (t) => {
  const r = repo(t, [1, 2]);
  const result = r.insert('C01-003');
  assert.equal(result.status, 0, result.stderr);
  const [bible, index] = r.read();
  assertInOrder(bible, ['#### C01-002', '#### C01-003', '<!-- END:C01 -->']);
  assert.deepEqual(rowIds(index), ['C01-001', 'C01-002', 'C01-003', 'C02-001']);
});

test('several cards in one insert each take the expected ID in turn', (t) => {
  const r = repo(t, [1, 3]);
  const result = r.insert('C01-002', 'C01-004', 'C01-005');
  assert.equal(result.status, 0, result.stderr);
  const [bible, index] = r.read();
  const order = ['C01-001', 'C01-002', 'C01-003', 'C01-004', 'C01-005', 'C02-001'];
  assert.deepEqual(headings(bible), order);
  assert.deepEqual(rowIds(index), order);
});

test('a refused ID changes nothing and names the expected ID', (t) => {
  const r = repo(t, [1, 2, 4]);
  const before = r.read();
  for (const [ids, expected] of [
    [['C01-005'], 'C01-003'], // skips the gap
    [['C01-002'], 'C01-003'], // already used
    [['C02-002'], 'C01-003'], // other chapter
    [['C01-003', 'C01-006'], 'C01-005'], // second card out of turn
    [['C01-003', 'C01-003'], 'C01-005'], // given twice
    [['C01-005', 'C01-003'], 'C01-003'], // wrong order
  ]) {
    const result = r.insert(...ids);
    assert.equal(result.status, 1, ids.join());
    assert.ok(result.stderr.includes(`Expected ${expected}`), `${ids.join()}: ${result.stderr}`);
    assert.deepEqual(r.read(), before, ids.join());
  }
});

test('a "####" line in a code block neither takes an ID nor places a card', (t) => {
  const fenced = '```text\n#### C01-002 example\n#### C01-009 example\n```\n';
  const r = repo(t, [1, 3], { 1: fenced });
  assert.equal(r.nextId(), 'C01-002');
  const result = r.insert('C01-002');
  assert.equal(result.status, 0, result.stderr);
  const [bible] = r.read();
  // After the whole code block, so not inserted inside it.
  assertInOrder(bible, [fenced, '#### C01-002 Title', '#### C01-003 Title']);
});

test('a card that leaves a code block open is refused', (t) => {
  const r = repo(t, [1, 3]);
  const before = r.read();
  const result = r.insertInto('C01', ['C01-002'], '```py\nprint(1)\n');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /code block is not closed/);
  assert.deepEqual(r.read(), before);
});

test('the first row of a chapter goes before the rows of later chapters', (t) => {
  const r = repo(t, []);
  const result = r.insert('C01-001');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(rowIds(r.read()[1]), ['C01-001', 'C02-001']);
});
