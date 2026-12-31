#!/usr/bin/env python3
"""handbook_tool.py - insert confirmed cards in ID order to the Handbook without the LLM reading it.

Usage:
  python3 tools/handbook_tool.py insert --chapter L0 --date 2026-01-31 card1.md [card2.md ...]
  python3 tools/handbook_tool.py pop-draft --id P-003      # prints draft, removes it from PENDING.md
  python3 tools/handbook_tool.py next-id --chapter L0      # prints the ID insert expects: lowest gap, else next

Each card file starts with:  #### L0-030 Short title   (ID must match --chapter)
insert takes only the expected ID (see next-id); several cards must follow that order.
Layout assumed (see section 2 of the spec):
  handbook/AI_Engineering_Handbook.md   one file, chapters end with <!-- END:Lx -->
  handbook/INDEX.md                  '## Update log' table + '## Card list' table
  handbook/PENDING.md                drafts, each starting '#### P-nnn Title'
Standard library only. Makes a .bak copy of every file it changes.
"""
import argparse, re, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BIBLE = ROOT / "source" / "AI_Engineering_Handbook.md"
INDEX = ROOT / "source" / "INDEX.md"
PENDING = ROOT / "source" / "PENDING.md"

def die(msg):
    sys.exit("ERROR: " + msg)

def write(path, text):
    shutil.copy2(path, str(path) + ".bak")
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)  # atomic on same filesystem

def unfenced_lines(text):
    """(line number, offset, line) of each line outside a code block."""
    fenced, pos = False, 0
    for number, line in enumerate(text.splitlines(keepends=True), 1):
        if re.match(r"\s*```", line):
            fenced = not fenced
        elif not fenced:
            yield number, pos, line
        pos += len(line)

def parse_card(path):
    text = Path(path).read_text(encoding="utf-8").strip() + "\n"
    m = re.match(r"#### ([A-Z]\d+-\d{3}) (.+)\n", text)
    if not m:
        die(f"{path}: first line must be '#### <ID> <title>'")
    if len(re.findall(r"^\s*```", text, re.M)) % 2:
        die(f"{path}: a code block is not closed")
    for n, _, line in unfenced_lines(text):
        if re.match(r"##(?!#)", line):
            die(f"{path}: line {n} starts with '##' outside a code block; the build would reject it")
    return m.group(1), m.group(2).strip(), text

def bump(version):
    m = re.fullmatch(r"v(\d+)\.(\d+)", version)
    if not m:
        die(f"cannot bump version {version!r}")
    return f"v{m.group(1)}.{int(m.group(2)) + 1}"

def card_headings(bible, chapter):
    """(number, offset) of each card heading of the chapter."""
    for _, pos, line in unfenced_lines(bible):
        m = re.match(rf"#### {re.escape(chapter)}-(\d{{3}})\b", line)
        if m:
            yield int(m.group(1)), pos

def index_row(line, chapter):
    """The card number of an INDEX.md row of this chapter, else None."""
    m = re.match(rf"\| {re.escape(chapter)}-(\d{{3}}) \|", line)
    return int(m.group(1)) if m else None

def used_numbers(bible, index, chapter):
    rows = {index_row(line, chapter) for line in index.split("\n")} - {None}
    return rows | {n for n, _ in card_headings(bible, chapter)}

def expected_id(chapter, used):
    """The lowest missing ID of the chapter; with no gap, that is the next one."""
    n = 1
    while n in used:
        n += 1
    return f"{chapter}-{n:03d}"

def cmd_insert(a):
    bible = BIBLE.read_text(encoding="utf-8")
    index = INDEX.read_text(encoding="utf-8")
    marker = f"<!-- END:{a.chapter} -->"
    if bible.count(marker) != 1:
        die(f"marker {marker} must occur exactly once (found {bible.count(marker)})")
    cards = [parse_card(p) for p in a.cards]
    if len(cards) > 3:
        die("max 3 cards per session")
    # Every card is checked before anything is written; each must be the expected ID in turn.
    used = used_numbers(bible, index, a.chapter)
    numbers = []
    for cid, _, _ in cards:
        expected = expected_id(a.chapter, used)
        if cid != expected:
            die(f"{cid} refused. Expected {expected}. Nothing was changed.")
        numbers.append(int(cid[-3:]))
        used.add(numbers[-1])
    # Handbook: before the first card with a higher number, else at the end of the chapter.
    for n, (_, _, text) in zip(numbers, cards):
        at = next((pos for m, pos in card_headings(bible, a.chapter) if m > n), bible.index(marker))
        bible = bible[:at] + text + "\n" + bible[at:]
    # card list: before the first row with a higher ID in the table under '## Card list'
    head = re.search(r"^## Card list.*\n", index, re.M)
    if not head:
        die("INDEX.md has no '## Card list' heading")
    lines = index.split("\n")
    start = index[:head.end()].count("\n")
    while start < len(lines) and not lines[start].startswith("|"):
        start += 1
    for cid, title, _ in cards:
        end = next((i for i in range(start, len(lines)) if not lines[i].startswith("|")), len(lines))
        rows = ((i, re.match(r"\| ([A-Z]\d+-\d{3}) \|", lines[i])) for i in range(start, end))
        at = next((i for i, m in rows if m and m.group(1) > cid), end)
        lines.insert(at, f"| {cid} | {title.replace('|', chr(92) + '|')} | {a.date} |")
    index = "\n".join(lines)
    # update log: bump version, add row right under the table header
    m = re.search(r"^\| (v\d+\.\d+) \|", index, re.M)
    new_v = bump(m.group(1)) if m else "v1.0"
    ids = ", ".join(cid for cid, _, _ in cards)
    row = f"| {new_v} | {a.date} | Added {ids}. |\n"
    sep = re.search(r"^## Update log\n(?:.*\n)*?\|[-| ]+\|\n", index, re.M)
    if not sep:
        die("INDEX.md has no '## Update log' table")
    index = index[:sep.end()] + row + index[sep.end():]
    write(BIBLE, bible)
    write(INDEX, index)
    print(f"OK {new_v}: inserted {ids} in chapter {a.chapter}")

def cmd_pop(a):
    text = PENDING.read_text(encoding="utf-8")
    m = re.search(rf"^#### {re.escape(a.id)} .*?(?=^#### |\Z)", text, re.M | re.S)
    if not m:
        die(f"{a.id} not found in PENDING.md")
    print(m.group(0).strip())
    write(PENDING, text[:m.start()] + text[m.end():])

def cmd_next(a):
    bible = BIBLE.read_text(encoding="utf-8")
    index = INDEX.read_text(encoding="utf-8")
    print(expected_id(a.chapter, used_numbers(bible, index, a.chapter)))

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
s = p.add_subparsers(dest="cmd", required=True)
i = s.add_parser("insert"); i.add_argument("--chapter", required=True); i.add_argument("--date", required=True); i.add_argument("cards", nargs="+"); i.set_defaults(f=cmd_insert)
d = s.add_parser("pop-draft"); d.add_argument("--id", required=True); d.set_defaults(f=cmd_pop)
n = s.add_parser("next-id"); n.add_argument("--chapter", required=True); n.set_defaults(f=cmd_next)
a = p.parse_args(); a.f(a)
