#!/usr/bin/env python3
"""handbook_tool.py - append confirmed cards to the Handbook without the LLM reading it.

Usage:
  python3 tools/handbook_tool.py insert --chapter L0 --date 2026-01-31 card1.md [card2.md ...]
  python3 tools/handbook_tool.py pop-draft --id P-003      # prints draft, removes it from PENDING.md
  python3 tools/handbook_tool.py next-id --chapter L0      # prints next free card ID

Each card file starts with:  #### L0-030 Short title   (ID must match --chapter)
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

def parse_card(path):
    text = Path(path).read_text(encoding="utf-8").strip() + "\n"
    m = re.match(r"#### ([A-Z]\d+-\d{3}) (.+)\n", text)
    if not m:
        die(f"{path}: first line must be '#### <ID> <title>'")
    fenced = False
    for n, line in enumerate(text.split("\n"), 1):
        if re.match(r"\s*```", line):
            fenced = not fenced
        elif not fenced and re.match(r"##(?!#)", line):
            die(f"{path}: line {n} starts with '##' outside a code block; the build would reject it")
    return m.group(1), m.group(2).strip(), text

def bump(version):
    m = re.fullmatch(r"v(\d+)\.(\d+)", version)
    if not m:
        die(f"cannot bump version {version!r}")
    return f"v{m.group(1)}.{int(m.group(2)) + 1}"

def cmd_insert(a):
    bible = BIBLE.read_text(encoding="utf-8")
    index = INDEX.read_text(encoding="utf-8")
    marker = f"<!-- END:{a.chapter} -->"
    if bible.count(marker) != 1:
        die(f"marker {marker} must occur exactly once (found {bible.count(marker)})")
    cards = [parse_card(p) for p in a.cards]
    if len(cards) > 3:
        die("max 3 cards per session")
    seen = set()
    for cid, _, _ in cards:
        if cid in seen:
            die(f"{cid} is given twice in this insert; each card needs its own ID")
        seen.add(cid)
    for cid, title, _ in cards:
        if not cid.startswith(a.chapter + "-"):
            die(f"{cid} does not belong to chapter {a.chapter}")
        if re.search(rf"^#### {re.escape(cid)} ", bible, re.M) or f"| {cid} |" in index:
            die(f"{cid} already exists; update the card instead of duplicating it")
    block = "\n".join(t for _, _, t in cards)
    bible = bible.replace(marker, block + "\n" + marker)
    # card list: append rows after the last row of the table under '## Card list'
    head = re.search(r"^## Card list.*\n", index, re.M)
    if not head:
        die("INDEX.md has no '## Card list' heading")
    lines = index.split("\n")
    i = index[:head.end()].count("\n")
    while i < len(lines) and not lines[i].startswith("|"):
        i += 1
    while i < len(lines) and lines[i].startswith("|"):
        i += 1
    rows = [f"| {cid} | {title.replace('|', chr(92) + '|')} | {a.date} |" for cid, title, _ in cards]
    lines[i:i] = rows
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
    print(f"OK {new_v}: inserted {ids} before {marker}")

def cmd_pop(a):
    text = PENDING.read_text(encoding="utf-8")
    m = re.search(rf"^#### {re.escape(a.id)} .*?(?=^#### |\Z)", text, re.M | re.S)
    if not m:
        die(f"{a.id} not found in PENDING.md")
    print(m.group(0).strip())
    write(PENDING, text[:m.start()] + text[m.end():])

def cmd_next(a):
    ids = re.findall(rf"\| ({re.escape(a.chapter)}-(\d{{3}})) \|", INDEX.read_text(encoding="utf-8"))
    n = max((int(x[1]) for x in ids), default=0) + 1
    print(f"{a.chapter}-{n:03d}")

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
s = p.add_subparsers(dest="cmd", required=True)
i = s.add_parser("insert"); i.add_argument("--chapter", required=True); i.add_argument("--date", required=True); i.add_argument("cards", nargs="+"); i.set_defaults(f=cmd_insert)
d = s.add_parser("pop-draft"); d.add_argument("--id", required=True); d.set_defaults(f=cmd_pop)
n = s.add_parser("next-id"); n.add_argument("--chapter", required=True); n.set_defaults(f=cmd_next)
a = p.parse_args(); a.f(a)
