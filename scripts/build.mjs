// Static site generator: AI Engineering Handbook (markdown) -> dist/index.html
// Zero dependencies. Exports parse, render, build. CLI runs only when invoked directly.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Card IDs have the shape handbook_tool.py accepts: C01-001.
const CHAPTER_ID = String.raw`[A-Z]\d+`;
const CARD_ID = String.raw`${CHAPTER_ID}-\d{3}`;
const CARD_RE = new RegExp(String.raw`^#### (${CARD_ID})\s+(.+?)\s*$`);
const TITLELESS_CARD_RE = new RegExp(String.raw`^#### ${CARD_ID}\s*$`);
const CHAPTER_RE = new RegExp(String.raw`^(${CHAPTER_ID})\s+(.+)$`);
// The one ## heading that is not a chapter; its text is rendered after the chapters.
const HOW_TITLE = 'How this handbook works';
// A row of the TRACK.md table: | C01 | title |
const TRACK_ROW_RE = new RegExp(String.raw`^\|\s*(${CHAPTER_ID})\s*\|\s*([^|\s][^|]*?)\s*\|\s*$`);
// The table's header and separator lines.
const TRACK_HEAD_RE = /^\|\s*ID\s*\||^\|[-:|\s]+$/;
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

export function parseTrack(md) {
  const track = md
    .split(/\r?\n/)
    .filter((line) => line.startsWith('|') && !TRACK_HEAD_RE.test(line))
    .map((line) => {
      const m = TRACK_ROW_RE.exec(line);
      if (!m) throw new Error(`Bad row in TRACK.md: "${line}". Expected "| <ID> | <title> |".`);
      return { id: m[1], title: m[2] };
    });
  if (!track.length) throw new Error('TRACK.md has no "| ID | Title |" rows');
  const dup = track.find((t, i) => track.findIndex((u) => u.id === t.id) !== i);
  if (dup) throw new Error(`Duplicate chapter ID in TRACK.md: ${dup.id}`);
  return track;
}

export function parse(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const front = { intro: [], how: [] }; // the text before and after the chapters
  const chapters = [];
  const cardIds = [];
  const seen = new Set();

  let inFence = false;
  let privateLevel = 0; // heading level that started a private block, 0 = none
  let top = 'intro'; // 'intro' | 'chapter' | 'how' | null (dropped)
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
        if (text === HOW_TITLE) {
          top = 'how';
          continue;
        }
        const m = CHAPTER_RE.exec(text);
        if (!m) {
          throw new Error(
            `Bad chapter heading on line ${index + 1}: "${line}". Expected "## <ID> <title>", for example "## C01 Learn Python".`,
          );
        }
        top = 'chapter';
        // A second "##" block with the same ID continues the chapter.
        chapter = chapters.find((c) => c.id === m[1]);
        if (chapter) chapter.intro.push('');
        else chapters.push((chapter = { id: m[1], name: m[2], sections: [], intro: [] }));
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
        } else {
          front[top]?.push(`**${text}**`);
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
    else front[top]?.push(line);
  }

  for (const ch of chapters) {
    ch.intro = trimEdges(ch.intro);
    for (const s of ch.sections) {
      s.lines = trimEdges(s.lines);
      for (const c of s.cards) Object.assign(c, splitCard(c.lines));
    }
    ch.sections = ch.sections.filter((s) => s.heading || s.lines.length || s.cards.length);
  }
  return { intro: trimEdges(front.intro), how: trimEdges(front.how), chapters, cardIds };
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
  // Footer: "Confirmed <date> · <chapter> · Concept: <name> · ..."
  const date = /^Confirmed (\d{4}-\d{2}-\d{2})/.exec(confirmed ?? '')?.[1] ?? null;
  const name = /·\s*Concept:\s*([^·]+)/.exec(confirmed ?? '')?.[1].trim();
  const concept = name && !hasPending(name) ? name : null;
  return { fields: fields.map((f) => trimEdges(f.lines)), confirmed, date, concept };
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

const chapterCards = (ch) => ch.sections.flatMap((s) => s.cards);

// Cards by their footer Concept. The group with the earliest confirmed card comes first;
// on the same date, source order. A card without a date counts as the newest.
function conceptGroups(cards) {
  const groups = new Map();
  for (const c of cards) {
    const name = c.concept ?? 'General';
    const g = groups.get(name) ?? { name, first: '9999', cards: [] };
    if (c.date && c.date < g.first) g.first = c.date;
    g.cards.push(c);
    groups.set(name, g);
  }
  return [...groups.values()].sort((a, b) => a.first.localeCompare(b.first));
}

// With a track, chapters follow its order and titles, and every card must belong to it.
function orderChapters(chapters, track) {
  const filled = chapters.filter((ch) => chapterCards(ch).length);
  if (!track) return filled;
  const known = new Set(track.map((t) => t.id));
  for (const ch of filled) {
    for (const { id } of chapterCards(ch)) {
      const chapterId = id.split('-')[0];
      if (!known.has(chapterId)) throw new Error(`Card ${id}: chapter ${chapterId} is not in TRACK.md`);
      if (chapterId !== ch.id) throw new Error(`Card ${id} is outside its "## ${chapterId}" chapter`);
    }
  }
  return track.flatMap(({ id, title }) => {
    const ch = filled.find((c) => c.id === id);
    return ch ? [{ ...ch, name: title }] : [];
  });
}

function renderContents(track, chapters) {
  const items = track.map(({ id, title }) => {
    const label = escapeHtml(`${id} ${title}`);
    const ch = chapters.find((c) => c.id === id);
    if (!ch) return `<li>${label} <span class="meta">coming next</span></li>`;
    const cards = chapterCards(ch);
    const count = `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`;
    const concepts = conceptGroups(cards).map((g) => `<li>${inline(g.name)}</li>`).join('');
    return `<li><a href="#${anchorId(id)}">${label}</a> <span class="meta">${count}</span><ul>${concepts}</ul></li>`;
  });
  return `<nav id="contents">\n<h2>Contents</h2>\n<ul>\n${items.join('\n')}\n</ul>\n</nav>`;
}

function renderChapter(ch) {
  const title = ch.id ? `${ch.id} ${ch.name}` : ch.name;
  const anchor = ch.id ? anchorId(ch.id) : slugify(ch.name);
  const lead = ch.intro.length ? renderMarkdown(ch.intro) + '\n' : '';
  // Prose written under a source "###" heading is kept; the cards are grouped by concept.
  const prose = ch.sections
    .filter((s) => s.lines.length)
    .map((s) => (s.heading ? `<h3>${escapeHtml(s.heading)}</h3>\n` : '') + renderMarkdown(s.lines) + '\n')
    .join('');
  const groups = conceptGroups(chapterCards(ch))
    .map((g) => `<section class="group">\n<h3>${inline(g.name)}</h3>\n${g.cards.map(renderCard).join('\n')}\n</section>`)
    .join('\n');
  return `<section id="${anchor}" class="chapter">\n<h2>${escapeHtml(title)}</h2>\n${lead}${prose}${groups}\n</section>`;
}

export function render(model, opts = {}) {
  const date = opts.date || new Date().toISOString().slice(0, 10);
  const { intro, how, cardIds } = model;
  const chapters = orderChapters(model.chapters, opts.track);
  const introHtml = intro.length ? `<section id="intro">\n${renderMarkdown(intro)}\n</section>` : '';
  const contentsHtml = opts.track ? renderContents(opts.track, chapters) : '';
  const chapterHtml = chapters.map(renderChapter).join('\n');
  const howHtml = how.length
    ? `<section id="${slugify(HOW_TITLE)}">\n<h2>${HOW_TITLE}</h2>\n${renderMarkdown(how)}\n</section>`
    : '';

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
    contentsHtml,
    chapterHtml,
    howHtml,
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
  const cards = new Map(model.chapters.flatMap(chapterCards).map((c) => [c.id, c]));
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
  // An empty TRACK.md must fail, not switch the chapter check off.
  const track = opts.track === undefined ? null : parseTrack(opts.track);
  return {
    html: render(model, { date: opts.date, track }),
    cards: model.cardIds.length,
    latest: latest(model, opts.index),
  };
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
  // INDEX.md (card dates for latest.json) and TRACK.md (chapter order) sit next to the source.
  // Only a custom source may lack them; for the real Handbook a missing file fails the build.
  const sibling = (name) => {
    const path = join(dirname(src), name);
    return !customSrc || existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  };
  const { html, cards, latest: newest } = build(readFileSync(src, 'utf8'), {
    index: sibling('INDEX.md'),
    track: sibling('TRACK.md'),
  });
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
