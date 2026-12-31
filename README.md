# AI Engineering Handbook

A static handbook generated from a personal AI engineering manual.

The source of truth is `source/AI_Engineering_Handbook.md`; `source/INDEX.md` lists its cards. A build step turns it into a static site in `dist/`, which GitHub Pages publishes.

- Live site: https://alepax.com/AI_Engineering_Handbook/
- Author site: https://alepax.com

## How this handbook is updated

1. **Mentor validates.** A card is written only for something I proved myself and my mentor confirmed.
2. **Close.** The session ends with `close`, and the mentor prints the new cards and the streak line.
3. **`/publish`.** In Claude Code, the pasted close output is turned into a commit: cards go into the source through `tools/handbook_tool.py`, a row is added to `Streak_Log.md`, and after build and tests pass it is pushed to `main`.

A day without a new card is not published. `Streak_Log.md` therefore lists only published days, while its Total column still counts every study day, so Total can rise by more than one between two rows. Some earlier rows are for days without a card; they stay, because the log is append-only.

GitHub Pages then deploys through the workflow in `.github/workflows/pages.yml`. The build also writes [`latest.json`](https://alepax.com/AI_Engineering_Handbook/latest.json), a list of the three newest cards.

The contents and chapter order come from `source/TRACK.md`; the build fails on a card whose chapter is not listed there. Within a chapter, cards are shown in ID order (C01-001, C01-002, ...), and the contents link to each one; a card's footer names its concept. A new card takes the lowest missing ID of its chapter, or the next one if none is missing. `tools/handbook_tool.py` refuses any other ID, and an existing ID or anchor never changes.

To build and test locally:

```sh
npm run build
npm test
```

## Requirements

- Node.js 20 or later. The project has no npm dependencies.

## License

The handbook content is licensed under the [Creative Commons Attribution 4.0 International License (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). See [LICENSE](LICENSE).
