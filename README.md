# SI Navigator for Zotero

An early, installable Zotero plugin for finding **supporting information (SI)** and jumping to relevant PDF pages. Targets **Zotero 10.0.x**, matching the local development installation (10.0.9).

**[Download SI Navigator for Zotero (.xpi)](https://github.com/ic3paw/si-navigator/releases/latest/download/si-navigator-0.1.0.xpi)** · [Release notes](https://github.com/ic3paw/si-navigator/releases/latest)

## Install and use

1. Download the `.xpi` file from [GitHub Releases](https://github.com/ic3paw/si-navigator/releases/latest). Choose the XPI asset, not the source-code ZIP. Developers can build it with `python3 scripts/build.py`.
2. In Zotero, open **Tools → Plugins**, choose the gear menu → **Install Plugin From File…**, and select the XPI.
3. Select a paper and expand **SI Navigator** in the item pane. It is also available in the PDF reader's item pane.
4. Click **Find & download SI**. The paper needs a DOI or publisher URL. New papers are processed automatically while the plugin is enabled; the panel checkbox turns this off globally.
5. Search for `14`, `Compound 14`, `NMR`, `HRMS`, or other text. Click a result to open that SI at the matching page in a separate Zotero reader window, which you can place alongside the main article.

If discovery fails, attach the SI PDF yourself, then use **Use a PDF already attached to this paper → Mark as SI**. You can also add the `SI Navigator` tag to an attachment. Remove that tag to undo a manual designation (attachments whose titles or URLs explicitly identify SI are still detected).

## What this first version does

- Reads a publisher landing page, falling back to DOI resolution, and follows up to two explicitly labelled supplement pages.
- Recognizes supporting-information links, citation supplement metadata, and common ACS, RSC, Wiley, Springer/Nature, and Elsevier URL shapes. These are heuristics, not verified coverage of every publisher.
- Imports up to 12 discovered PDF candidates per run as child attachments using Zotero's PDF downloader. Other supplementary files and landing pages remain clickable publisher links.
- Prevents duplicate imports by attachment URL and serializes fetch jobs. Respects library/file write permissions.
- Uses Zotero's local PDF text extractor, caches pages in memory, and invalidates the cache when the PDF hash changes.
- Shows candidate procedure, proton/carbon NMR, and HRMS pages, with physical PDF page numbers and printed `S` labels when extractable. Navigation always uses physical page indexes.
- Removes its pane, observers, listeners, and pending timers when disabled. Already downloaded attachments remain in Zotero. An import already in progress may finish after disabling; no further jobs start.

## Current limits

This is a text-based prototype. It does **not** recognize chemical structures in figures, infer unlabeled compound identities, perform OCR on scanned spectra, or verify that a spectrum belongs to a compound. Search results describe text found on the same page and are explicitly presented as candidate matches. A query for `14` matches labels such as `compound 14` or `(14)`, rather than arbitrary numerical values.

Publisher authentication, anti-bot pages, JavaScript-only downloads, and some repository landing pages may prevent discovery. Failed fetches are shown in the panel and can be retried manually. There is no periodic background polling or backfill of an existing library. New-item detection waits briefly for import metadata; if DOI/URL metadata arrives much later, use the manual button.

Downloaded files and tags use normal Zotero storage/sync. The index is local to the session and rebuilt on demand; extracted text is not sent to an AI service. Automatic discovery contacts the paper's publisher/DOI and supplement hosts.

The plugin checks the latest GitHub release's `updates.json` for updates through Zotero's plugin updater. Each release must include both the XPI and its matching update manifest. GitHub hosts the source, downloads, and update metadata; it does not receive extracted PDF text.

## Development and verification

No npm dependencies are required. Node 18+ runs the unit tests; Python 3 builds the XPI.

```sh
node --test tests/*.test.cjs
python3 scripts/build.py
python3 scripts/smoke_zotero.py
```

The smoke test launches a separate Zotero process with a disposable profile and data directory. It generates a three-page PDF, runs the real PDF extractor, searches through the panel, opens the reader, exercises automatic downloading from a local fixture server, checks duplicates, and shuts down the plugin. It never opens your normal Zotero library. It leaves its temporary profile and log for debugging; use `--zotero /path/to/zotero` to select another executable.

Verified on Zotero 10.0.9 on macOS: all 13 unit/service tests and the real-app smoke test passed. The smoke test uses a controlled local article and PDF; live publisher coverage has not yet been validated.

- [Bootstrap](./bootstrap.js): lifecycle, new-item observer, pane registration.
- [Core](./src/core.js): discovery, page boundaries, and text matching.
- [Service](./src/service.js): fetching, attachments, indexing, and queue.
- [Panel](./src/panel.js): Zotero item/reader pane UI.
- [Tests](./tests): pure logic, mocked service tests, and real Zotero smoke harness.

Next milestones: real-paper publisher fixtures, reader text-selection shortcuts, persistent indexing, and explicit compound-to-procedure/spectrum links. Structure recognition and OCR need separate evaluation before the click-on-a-structure behavior in the concept mockup can be reliable.

## Publishing a release

Update the version in the manifest and package metadata, run the checks above, and commit the source. Create a GitHub release tagged `v<version>` at that commit and attach both generated files from `dist/`: `si-navigator-<version>.xpi` and `updates.json`. The update manifest includes the XPI's SHA-256 hash; upload the pair from the same build. Update the direct download link above when the version changes.
