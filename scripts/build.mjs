// Static site generator: AI Engineering Handbook (markdown) -> dist/index.html
// Zero dependencies. Exports parse, render, build. CLI runs only when invoked directly.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Card IDs have the shape handbook_tool.py accepts: C01-001.
const CARD_ID = String.raw`[A-Z]\d+-\d{3}`;
const CARD_RE = new RegExp(String.raw`^#### (${CARD_ID})\s+(.+?)\s*$`);
const TITLELESS_CARD_RE = new RegExp(String.raw`^#### ${CARD_ID}\s*$`);
const CHAPTER_RE = /^([A-Z]\d+)\s+(.+)$/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*$/;
const FENCE_RE = /^\s*```/;
const HR_RE = /^(-{3,}|\*{3,})$/;
const EM_STAR_RE = /(^|[^\w*])\*(?!\s)(.+?)\*(?![\w*])/g;
const EM_UNDERSCORE_RE = /(^|[^\w])_(?!\s)(.+?)_(?!\w)/g;

// ---------- helpers ----------

const isHr = (l) => HR_RE.test(l.trim());
const hasPending = (s) => s.includes('PENDING');
const anchorId = (id) => id.toLowerCase();
// Applies onCode to the content of each `code` span and onText to the rest.
const mapSpans = (text, onCode, onText) =>
  text.split(/(`[^`]+`)/).map((p, i) => (i % 2 ? onCode(p.slice(1, -1)) : onText(p))).join('');

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function trimEdges(lines) {
  const dead = (l) => l.trim() === '' || isHr(l);
  let start = 0;
  let end = lines.length;
  while (start < end && dead(lines[start])) start++;
  while (end > start && dead(lines[end - 1])) end--;
  return lines.slice(start, end);
}

// ---------- parse ----------

export function parse(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let intro = [];
  const chapters = [];
  const cardIds = [];
  const seen = new Set();

  let inFence = false;
  let privateLevel = 0; // heading level that started a private block, 0 = none
  let top = 'intro'; // 'intro' | 'chapter' | null (dropped)
  let chapter = null;
  let seenH2 = false;
  let section = null;
  let card = null;

  const ensureChapter = () => {
    if (!chapter) {
      chapter = { id: null, name: 'Cards', sections: [], intro: [] };
      chapters.push(chapter);
    }
    return chapter;
  };
  const ensureSection = () => {
    const c = ensureChapter();
    if (!section) {
      section = { heading: null, lines: [], cards: [] };
      c.sections.push(section);
    }
    return section;
  };

  for (let [index, line] of lines.entries()) {
    const fenceLine = FENCE_RE.test(line);
    if (fenceLine) inFence = !inFence;
    const hm = !inFence && !fenceLine ? HEADING_RE.exec(line) : null;

    // "##C03 Linux" is not a Markdown heading, so it would otherwise render as plain text.
    if (!inFence && /^##(?![#\s])/.test(line)) {
      throw new Error(
        `Bad chapter heading on line ${index + 1}: "${line}". Expected "## <ID> <title>", with a space after "##".`,
      );
    }

    if (hm) {
      const depth = hm[1].length;
      const text = hm[2];
      const cm = CARD_RE.exec(line);

      if (!cm && TITLELESS_CARD_RE.test(line)) throw new Error(`Card heading without title: ${line}`);

      if (cm) {
        // Cards are found by heading regex only; a card always ends a private block.
        privateLevel = 0;
        const id = cm[1];
        if (hasPending(cm[2])) {
          // Unconfirmed card: dropped entirely, its ID is not registered.
          card = null;
          privateLevel = depth;
          continue;
        }
        if (seen.has(id)) throw new Error(`Duplicate card ID: ${id}`);
        seen.add(id);
        cardIds.push(id);
        card = { id, title: cm[2], lines: [] };
        ensureSection().cards.push(card);
        continue;
      }

      if (privateLevel && depth <= privateLevel) privateLevel = 0;
      if (privateLevel) continue;

      if (depth === 1) {
        // The page title; the text under it, up to the first ## heading, is the intro.
        top = seenH2 ? null : 'intro'; chapter = section = card = null;
        continue;
      }
      if (depth === 2) {
        seenH2 = true;
        chapter = section = card = null;
        top = null;
        if (/^Practice queue/i.test(text) || hasPending(text)) {
          privateLevel = 2;
          continue;
        }
        const m = CHAPTER_RE.exec(text);
        if (!m) {
          throw new Error(
            `Bad chapter heading on line ${index + 1}: "${line}". Expected "## <ID> <title>", for example "## C01 Learn Python".`,
          );
        }
        top = 'chapter';
        chapter = { id: m[1], name: m[2], sections: [], intro: [] };
        chapters.push(chapter);
        continue;
      }
      if (depth === 3) {
        card = null;
        if (/^Not yet solid/i.test(text) || hasPending(text)) {
          privateLevel = 3;
          section = null;
          continue;
        }
        if (top === 'chapter') {
          section = { heading: text, lines: [], cards: [] };
          chapter.sections.push(section);
        } else if (top === 'intro') {
          intro.push(`**${text}**`);
        }
        continue;
      }
      // deeper non-card headings: keep as a bold paragraph in the current block
      line = `**${text}**`;
    }

    if (privateLevel) continue;
    if (!inFence && /^<!--.*-->\s*$/.test(line)) continue;

    if (card) card.lines.push(line);
    else if (top === 'chapter') (section ? section.lines : chapter.intro).push(line);
    else if (top === 'intro') intro.push(line);
  }

  intro = trimEdges(intro);
  for (const ch of chapters) {
    ch.intro = trimEdges(ch.intro);
    for (const s of ch.sections) {
      s.lines = trimEdges(s.lines);
      for (const c of s.cards) Object.assign(c, splitCard(c.lines));
    }
    ch.sections = ch.sections.filter((s) => s.heading || s.lines.length || s.cards.length);
  }
  return { intro, chapters, cardIds };
}

function splitCard(rawLines) {
  const lines = trimEdges(rawLines);
  let confirmed = null;
  const fields = [];
  let cur = null;
  let fence = false;
  for (const line of lines) {
    const fenceLine = FENCE_RE.test(line);
    if (fenceLine) fence = !fence;
    if (!fence && !fenceLine) {
      if (/^_Confirmed.*_\s*$/.test(line.trim())) {
        confirmed = line.trim().slice(1, -1);
        continue;
      }
      if (/^\*\*[^*]+\*\*/.test(line)) {
        cur = { lines: [] };
        fields.push(cur);
      }
    }
    if (!cur) {
      cur = { lines: [] };
      fields.push(cur);
    }
    cur.lines.push(line);
  }
  return { fields: fields.map((f) => trimEdges(f.lines)), confirmed };
}

// ---------- markdown subset renderer ----------

function inline(text) {
  return mapSpans(
    text,
    (code) => `<code>${escapeHtml(code)}</code>`,
    (p) => {
      let s = escapeHtml(p);
      s = s.replace(/\[([^\]]+)\]\((#[\w-]+)\)/g, '<a href="$2">$1</a>');
      s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      s = s.replace(EM_STAR_RE, '$1<em>$2</em>');
      s = s.replace(EM_UNDERSCORE_RE, '$1<em>$2</em>');
      return s;
    },
  );
}

const LIST_RE = /^\s*([-*+]|\d+\.)\s+(.*)$/;
const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
const splitRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

export function renderMarkdown(src) {
  const lines = Array.isArray(src) ? src : String(src).split('\n');
  const out = [];
  let i = 0;
  const startsBlock = (idx) => {
    const l = lines[idx];
    return (
      FENCE_RE.test(l) || LIST_RE.test(l) || /^\s*>/.test(l) || isHr(l) ||
      (/^\s*\|/.test(l) && idx + 1 < lines.length && isTableSep(lines[idx + 1]))
    );
  };

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') { i++; continue; }

    const fm = /^\s*```\s*([\w+-]*)/.exec(line);
    if (fm) {
      const code = [];
      i++;
      while (i < lines.length && !FENCE_RE.test(lines[i])) code.push(lines[i++]);
      i++;
      const cls = fm[1] ? ` class="language-${escapeHtml(fm[1])}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (isHr(line)) { out.push('<hr>'); i++; continue; }

    if (/^\s*>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${renderMarkdown(q)}</blockquote>`);
      continue;
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!hasPending(lines[i])) rows.push(splitRow(lines[i]));
        i++;
      }
      const th = head.map((c) => `<th>${inline(c)}</th>`).join('');
      const body = rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('');
      out.push(`<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`);
      continue;
    }
    const lm = LIST_RE.exec(line);
    if (lm) {
      const ordered = /\d/.test(lm[1]);
      const items = [];
      while (i < lines.length) {
        const m = LIST_RE.exec(lines[i]);
        if (m && /\d/.test(m[1]) === ordered) items.push(m[2]);
        else if (m || lines[i].trim() === '' || !/^\s+\S/.test(lines[i])) break;
        else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      const kept = items.filter((t) => !hasPending(t));
      if (kept.length) out.push(`<${tag}>${kept.map((t) => `<li>${inline(t)}</li>`).join('')}</${tag}>`);
      continue;
    }
    const para = [line];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !startsBlock(i)) para.push(lines[i++]);
    const text = para.map((l) => l.trim()).join('\n');
    if (!hasPending(text)) out.push(`<p>${inline(text)}</p>`);
  }
  return out.join('\n');
}

// ---------- render ----------

function renderCard(c) {
  const fields = c.fields.map((f) => `<div class="field">${renderMarkdown(f)}</div>`).join('\n');
  const conf = c.confirmed ? `\n<p class="confirmed">${inline(c.confirmed)}</p>` : '';
  return (
    `<article id="${anchorId(c.id)}" class="card">\n` +
    `<h4><span class="card-id">${escapeHtml(c.id)}</span> ${inline(c.title)}</h4>\n${fields}${conf}\n</article>`
  );
}

export function render(model, opts = {}) {
  const date = opts.date || new Date().toISOString().slice(0, 10);
  const { intro, chapters, cardIds } = model;
  const introHtml = intro.length ? `<section id="intro">\n${renderMarkdown(intro)}\n</section>` : '';

  const chapterHtml = chapters
    .map((ch) => {
      const title = ch.id ? `${ch.id} ${ch.name}` : ch.name;
      const anchor = ch.id ? ch.id.toLowerCase() : slugify(ch.name);
      const secs = ch.sections
        .map((s) => {
          const h = s.heading ? `<h3>${escapeHtml(s.heading)}</h3>\n` : '';
          const body = s.lines.length ? renderMarkdown(s.lines) + '\n' : '';
          return `<section class="group">\n${h}${body}${s.cards.map(renderCard).join('\n')}\n</section>`;
        })
        .join('\n');
      const lead = ch.intro.length ? renderMarkdown(ch.intro) + '\n' : '';
      return `<section id="${anchor}" class="chapter">\n<h2>${escapeHtml(title)}</h2>\n${lead}${secs}\n</section>`;
    })
    .join('\n');

  const parts = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>AI Engineering Handbook</title>',
    '<link rel="stylesheet" href="site.css">',
    '</head>',
    '<body>',
    '<header>',
    '<h1>AI Engineering Handbook</h1>',
    '</header>',
    '<main>',
    introHtml,
    chapterHtml,
    '</main>',
    `<footer><p>CC BY 4.0 · generated ${date} from the Handbook, ${cardIds.length} cards</p></footer>`,
    '</body>',
    '</html>',
    '',
  ];
  return parts.filter((p) => p !== '').join('\n') + '\n';
}

// ---------- latest.json ----------

const SITE_URL = 'https://alepax.com/AI_Engineering_Handbook/';
// A row of the INDEX.md card list: | C01-001 | title | 2026-01-31 |
const INDEX_ROW_RE = new RegExp(String.raw`^\| (${CARD_ID}) \|.*\| (\d{4}-\d{2}-\d{2}) \|\s*$`, 'gm');

// Inline Markdown -> plain text; code spans keep their content verbatim.
const plain = (text) =>
  mapSpans(text, (code) => code, (p) =>
    p
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*/g, '')
      .replace(EM_STAR_RE, '$1$2')
      .replace(EM_UNDERSCORE_RE, '$1$2'),
  );

const RULE_LABEL = '**Rule:**';
// A line that ends the Rule paragraph: blank, fence, list item, quote or table.
const PARAGRAPH_END_RE = /^\s*($|```|[-*+]\s|\d+\.\s|>|\|)/;

function ruleSummary(card) {
  const field = card.fields.find((f) => f[0].startsWith(RULE_LABEL));
  if (!field) return '';
  const end = field.findIndex((l, i) => i > 0 && PARAGRAPH_END_RE.test(l));
  const paragraph = end === -1 ? field : field.slice(0, end);
  const text = paragraph.map((l) => l.trim()).join(' ').slice(RULE_LABEL.length).trim();
  return hasPending(text) ? '' : plain(text);
}

// The newest cards by their INDEX.md date; on the same date the later row is newer.
export function latest(model, indexMd = '', limit = 3) {
  const cards = new Map(
    model.chapters.flatMap((ch) => ch.sections.flatMap((s) => s.cards)).map((c) => [c.id, c]),
  );
  return [...indexMd.matchAll(INDEX_ROW_RE)]
    .map((m) => ({ card: cards.get(m[1]), date: m[2] }))
    .filter((row) => row.card)
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit)
    .map(({ card, date }) => ({
      id: card.id,
      title: plain(card.title),
      date,
      summary: ruleSummary(card),
      url: `${SITE_URL}#${anchorId(card.id)}`,
    }));
}

export function build(md, opts = {}) {
  const model = parse(md);
  return { html: render(model, opts), cards: model.cardIds.length, latest: latest(model, opts.index) };
}

// ---------- CLI ----------

// Optional argv: [2] = source markdown path (default: the real Handbook), [3] = output dir.
// Without [2] the output goes to ROOT/dist. With a custom [2] the build writes only if [3]
// is given (to that dir); otherwise it just parses and prints the card count. This lets
// tests exercise the CLI on fixtures without touching dist/.
function main() {
  const customSrc = process.argv[2];
  const src = customSrc ? resolve(customSrc) : join(ROOT, 'source', 'AI_Engineering_Handbook.md');
  const outDir = customSrc ? (process.argv[3] ? resolve(process.argv[3]) : null) : join(ROOT, 'dist');
  // INDEX.md sits next to the source and carries the card dates for latest.json.
  const indexPath = join(dirname(src), 'INDEX.md');
  // Only a custom source may lack it; for the real Handbook a missing file fails the build.
  const index = !customSrc || existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
  const { html, cards, latest: newest } = build(readFileSync(src, 'utf8'), { index });
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'index.html'), html, 'utf8');
    writeFileSync(join(outDir, 'latest.json'), JSON.stringify(newest, null, 2) + '\n', 'utf8');
    const css = join(ROOT, 'site.css');
    if (existsSync(css)) copyFileSync(css, join(outDir, 'site.css'));
  }
  console.log(`cards: ${cards}`);
}

// Compare real paths (case-insensitive on Windows) so symlinks, relative paths and
// drive-letter casing do not defeat the check.
const normPath = (p) => {
  const r = realpathSync(resolve(p));
  return process.platform === 'win32' ? r.toLowerCase() : r;
};

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return normPath(process.argv[1]) === normPath(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
