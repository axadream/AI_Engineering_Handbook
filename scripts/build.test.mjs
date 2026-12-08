import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { parse, build } from './build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (n) => readFileSync(join(here, 'fixtures', n), 'utf8');
const fixturePath = (n) => join(here, 'fixtures', n);
const source = readFileSync(join(here, '..', 'source', 'AI_Engineering_Handbook.md'), 'utf8');
const sourceIds = [...source.matchAll(/^#### ([A-Z]\d+-\d{3})\b/gm)].map((m) => m[1]);

// Runs the build CLI in a child process. Argv: [src?, outDir?]; with no args it builds the real source into dist/.
const cli = (...args) => spawnSync(process.execPath, [join(here, 'build.mjs'), ...args], { encoding: 'utf8' });

test('card after a "Not yet solid" block is found', () => {
  const { cardIds } = parse(fixture('private.md'));
  assert.deepEqual(cardIds, ['C01-001', 'C01-002', 'C01-003']);
  const { html } = build(fixture('private.md'));
  assert.match(html, /<article id="c01-002"/);
});

test('private sections and PENDING content are absent', () => {
  const { html } = build(fixture('private.md'));
  for (const bad of ['SECRETNOTE', 'PRIVATEQUEUE', 'PENDING', 'Not yet solid', 'Practice queue', 'END:C01']) {
    assert.ok(!html.includes(bad), `output must not contain ${bad}`);
  }
  assert.ok(html.includes('Kept gotcha'));
  assert.match(html, /id="c01"/);
});

test('every card ID in the real source is an id in the HTML', () => {
  const { html, cards } = build(source);
  assert.equal(cards, sourceIds.length);
  for (const id of sourceIds) assert.ok(html.includes(`id="${id.toLowerCase()}"`), id);
  assert.match(html, /CC BY 4\.0 · generated \d{4}-\d{2}-\d{2} from the Handbook, \d+ cards/);
});

test('duplicate card ID makes build throw', () => {
  assert.throws(() => build(fixture('duplicate.md')), /Duplicate card ID: C01-001/);
});

test('code blocks are HTML-escaped', () => {
  const { html } = build(fixture('code.md'));
  assert.ok(html.includes('<pre><code class="language-html">'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('the intro is kept, a ### heading in it survives as bold text', () => {
  const { html } = build(fixture('howto.md'));
  assert.ok(html.includes('<strong>Tips for reading</strong>'));
  assert.ok(!html.includes('### Tips'));
  assert.ok(html.includes('Read the cards in order.'));
  assert.ok(html.includes('Intro line.'));
});

test('PENDING card title is excluded, PENDING in a code fence is kept', () => {
  const { cardIds, chapters } = parse(fixture('pending.md'));
  assert.deepEqual(cardIds, ['C01-001', 'C01-003', 'C01-005']);
  const { html } = build(fixture('pending.md'));
  assert.ok(!html.includes('PENDING card title'));
  assert.ok(!html.includes('Private prose'));
  assert.ok(!html.includes('PENDING section'));
  assert.ok(html.includes('<pre><code class="language-text">PENDING inside code stays</code></pre>'));
  assert.ok(!html.includes('PENDING only item'));
  assert.ok(!html.includes('<ul></ul>'), 'an all-filtered list must emit no empty ul');
  assert.equal(chapters[0].sections.length, 2);
});

test('a card heading without a title throws', () => {
  assert.throws(() => build(fixture('titleless.md')), /Card heading without title: #### C01-001/);
});

test('CLI on the real source exits 0 and writes dist/index.html', () => {
  const r = cli();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), `cards: ${sourceIds.length}`);
  assert.ok(existsSync(join(here, '..', 'dist', 'index.html')));
});

test('CLI on a duplicate-ID fixture exits 1 with the error on stderr', () => {
  const r = cli(fixturePath('duplicate.md'));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Duplicate card ID: C01-001/);
});

test('CLI with a custom source and no output dir parses without writing', () => {
  const r = cli(fixturePath('howto.md'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'cards: 1');
});

test('CLI with a custom source and output dir writes only there', () => {
  const out = mkdtempSync(join(tmpdir(), 'handbook-build-'));
  try {
    const r = cli(fixturePath('howto.md'), out);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(out, 'index.html')));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('chapters are anchored by ID, an empty one still renders', () => {
  const { html } = build(fixture('howto.md'));
  assert.match(html, /<section id="c01" class="chapter">\n<h2>C01 Foundations<\/h2>/);
  assert.match(html, /<section id="c02" class="chapter">\n<h2>C02 Still empty<\/h2>/);
  assert.match(html, /<article id="c01-001" class="card">/);
});

test('text under a later # heading is not pulled into the intro', () => {
  const { html } = build('# Title\n\nKept.\n\n## C01 A\n\n# Drafts\n\nLATERTEXT\n');
  assert.ok(html.includes('Kept.'));
  assert.ok(!html.includes('LATERTEXT'));
});

test('a ## heading that is not "## <ID> <title>" makes the build throw', () => {
  for (const bad of ['## C11/B3 Capstone', '## Notes', '## C01', '## c01 Lower case']) {
    assert.throws(
      () => build(`# Title\n\n${bad}\n`),
      (err) => err.message.startsWith(`Bad chapter heading on line 3: "${bad}".`),
      bad,
    );
  }
});

test('a ## line inside a code fence is not treated as a heading', () => {
  assert.doesNotThrow(() => build('## C01 A\n\n```text\n## not a heading\n```\n'));
});

test('a chapter line without a space after ## makes the build throw', () => {
  assert.throws(() => build('# Title\n\n##C03 Linux\n'), /Bad chapter heading on line 3: "##C03 Linux"/);
});
