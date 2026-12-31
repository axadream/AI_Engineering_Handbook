import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { parse, build } from './build.mjs';
import { assertInOrder } from './assert-in-order.mjs';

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
    // The fixtures folder has no INDEX.md, so no card has a date.
    assert.deepEqual(JSON.parse(readFileSync(join(out, 'latest.json'), 'utf8')), []);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

const indexRows = (...rows) => rows.map(([id, date]) => `| ${id} | title \\| piped | ${date} |`).join('\r\n');
const cardsMd = (...cards) => `## C01 A\n\n${cards.map(([id, body]) => `#### ${id} T ${id}\n${body}\n`).join('\n')}`;

test('latest is empty without cards', () => {
  assert.deepEqual(build('## C01 A\n', { index: '| ID | Card | Date |\n|---|---|---|\n' }).latest, []);
});

test('latest lists the 3 newest cards, later row first on the same date', () => {
  const ids = ['C01-001', 'C01-002', 'C01-003', 'C01-004'];
  const md = cardsMd(...ids.map((id) => [id, '**Rule:** r.']));
  const index = indexRows(['C01-001', '2026-03-01'], ['C01-002', '2026-01-01'], ['C01-003', '2026-02-01'], ['C01-004', '2026-02-01']);
  assert.deepEqual(build(md, { index }).latest.map((c) => c.id), ['C01-001', 'C01-004', 'C01-003']);
});

test('latest entry carries the Rule as plain text and the card anchor', () => {
  const md = cardsMd(['C01-001', '**Rule:** call **`a ** 2`** to [square](#c01)\na number.\n**Self-test:** no.']);
  assert.deepEqual(build(md, { index: indexRows(['C01-001', '2026-01-31']) }).latest, [
    {
      id: 'C01-001',
      title: 'T C01-001',
      date: '2026-01-31',
      summary: 'call a ** 2 to square a number.',
      url: 'https://alepax.com/AI_Engineering_Handbook/#c01-001',
    },
  ]);
});

test('latest summary is the Rule paragraph only, without italic markers', () => {
  const index = indexRows(['C01-001', '2026-01-31']);
  for (const after of ['\nSecond paragraph.', '```text\ncode\n```', '- item', '> quote']) {
    const md = cardsMd(['C01-001', `**Rule:** *always* close _the_ file, not \`a_b_\`.\n${after}`]);
    assert.equal(build(md, { index }).latest[0].summary, 'always close the file, not a_b_.', after);
  }
});

test('latest omits PENDING cards and PENDING rules', () => {
  const md = '## C01 A\n\n#### C01-001 PENDING card\n**Rule:** x.\n\n#### C01-002 Kept\n**Rule:** PENDING.\n';
  const index = indexRows(['C01-001', '2026-01-01'], ['C01-002', '2026-01-02']);
  assert.deepEqual(build(md, { index }).latest.map((c) => [c.id, c.summary]), [['C01-002', '']]);
});

test('chapters are anchored by ID, one without cards has no section', () => {
  const { html } = build(fixture('howto.md'));
  assert.match(html, /<section id="c01" class="chapter">\n<h2>C01 Foundations<\/h2>/);
  assert.ok(!html.includes('id="c02"'));
  assert.ok(!html.includes('Still empty'));
  assert.match(html, /<article id="c01-001" class="card">/);
});

const trackMd = (...ids) => `| ID | Title |\n|---|---|\n${ids.map((id) => `| ${id} | Title ${id} |`).join('\n')}\n`;
const footer = (date, concept) => `_Confirmed ${date} · C01${concept ? ` · Concept: ${concept}` : ''} · Docs: x_`;
const articleIds = (html) => [...html.matchAll(/<article id="(.*?)"/g)].map((m) => m[1]);

test('contents and chapter sections follow the track order', () => {
  const md = '## C01 A\n\n#### C01-001 One\n\n## B1 B\n\n#### B1-001 Two\n';
  const { html } = build(md, { track: trackMd('B1', 'C02', 'C01') });
  const [contents] = /<nav id="contents">[\s\S]*?<\/nav>/.exec(html);
  assert.deepEqual([...contents.matchAll(/(\w+) Title \1/g)].map((m) => m[1]), ['B1', 'C02', 'C01']);
  assert.ok(contents.includes('<a href="#c01">C01 Title C01</a> <span class="meta">1 card</span>'));
  assert.ok(html.indexOf('<section id="b1"') < html.indexOf('<section id="c01"'));
});

test('a chapter without cards is "coming next" and not linked', () => {
  const md = '## C01 A\n\n#### C01-001 One\n\n## C02 B\n<!-- END:C02 -->\n';
  const { html } = build(md, { track: trackMd('C01', 'C02') });
  assert.ok(html.includes('<li>C02 Title C02 <span class="meta">coming next</span></li>'));
  assert.ok(!html.includes('href="#c02"'));
  assert.ok(!html.includes('<section id="c02"'));
});

test('cards are shown in ID order, whatever their source order, date or Concept', () => {
  const md = cardsMd(
    ['C01-010', footer('2026-01-01', 'Loops')],
    ['C01-002', footer('2026-02-01', 'Types, values')],
    ['C01-001', footer('2026-03-01', 'Loops')],
  );
  const { html } = build(md, { track: trackMd('C01') });
  assert.deepEqual(articleIds(html), ['c01-001', 'c01-002', 'c01-010']);
  assert.ok(!html.includes('<h3>'), 'no concept headings');
});

test('contents link each card by ID order, and the footer keeps the Concept', () => {
  const md = cardsMd(['C01-002', footer('2026-01-01', 'Loops')], ['C01-001', footer('2026-02-01', 'Types')]);
  const { html } = build(md, { track: trackMd('C01') });
  assert.ok(
    html.includes(
      '<ul><li><a href="#c01-001">C01-001 T C01-001</a></li><li><a href="#c01-002">C01-002 T C01-002</a></li></ul>',
    ),
  );
  assert.match(html, /<p class="confirmed">[^<]*Concept: Loops/);
});

test('a card whose chapter is not in the track fails the build', () => {
  const md = '## C12 Jobs\n\n#### C12-001 One\n';
  assert.throws(() => build(md, { track: trackMd('C01') }), /Card C12-001: chapter C12 is not in TRACK\.md/);
});

test('a card outside its own chapter fails the build', () => {
  const md = '## C01 A\n\n#### C02-001 One\n';
  assert.throws(() => build(md, { track: trackMd('C01', 'C02') }), /Card C02-001 is outside its "## C02" chapter/);
});

test('a track with no rows or a repeated ID fails the build', () => {
  for (const empty of ['', '# Track\n']) assert.throws(() => build('## C01 A\n', { track: empty }), /TRACK\.md has no/);
  for (const row of ['| c02 | Title |', '| C02 |', '| C02 | |']) {
    assert.throws(() => build('## C01 A\n', { track: `${trackMd('C01')}${row}\n` }), /Bad row in TRACK\.md/, row);
  }
  assert.throws(() => build('## C01 A\n', { track: trackMd('C01', 'C01') }), /Duplicate chapter ID in TRACK\.md: C01/);
});

test('"How this handbook works" renders after the chapters, wherever it is in the source', () => {
  const md = '# T\n\nIntro.\n\n## How this handbook works\n### Cards\nHOWTEXT\n\n## C01 A\n\n#### C01-001 One\n';
  const { html } = build(md, { track: trackMd('C01') });
  assertInOrder(html, ['Intro.', '<nav id="contents">', '<section id="c01"', '<section id="how-this-handbook-works">', 'HOWTEXT']);
  assert.ok(html.includes('<strong>Cards</strong>'));
});

test('a repeated chapter block continues the same chapter', () => {
  const md = '## C01 A\n\nFirst.\n\n## C01 A\n\nSecond.\n\n#### C01-001 One\n';
  const { chapters } = parse(md);
  assert.equal(chapters.length, 1);
  assert.deepEqual(chapters[0].intro.filter(Boolean), ['First.', 'Second.']);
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
