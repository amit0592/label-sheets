# CLAUDE.md

Guidance for AI assistants working on this repository.

## What this project is

Label Sheets is a static web app (Progressive Web App) that turns shipping-label PDFs into A4 sheets with dotted cut guides. It runs entirely in the browser. Uploaded files are never sent to a server, and this must stay true.

Hosted on GitHub Pages at https://<your-username>.github.io/label-sheets/

## Files

- `index.html`: page layout, controls, the "Update app" reset button, and script tags.
- `app-vector.js`: the active script. Detects label frames, copies labels as vector content with `embedPage` and clip paths, builds sheets, and splits sheets made by the app.
- `app.js`: the old raster version. Not loaded. Keep for reference only unless the user asks to remove it.
- `sw.js`: service worker. Caches the app files for offline use.
- `manifest.json`: install settings for Android and iPhone.
- `icon.svg`: app icon.
- `README.md`: user-facing documentation.
- `LICENSE`: MIT.

## Rules when changing code

- Keep processing on the device. Do not add network calls that send PDF content anywhere.
- Keep the library versions pinned in `index.html` (pdfjs-dist 3.11.174, pdf-lib 1.17.1) unless the user asks to upgrade.
- Any change to a file in the app shell (`index.html`, `app-vector.js`, `manifest.json`, `icon.svg`) requires bumping `CACHE` in `sw.js`, or installed copies will keep the old version.
- When `FILES` in `sw.js` changes, update it to match the files the app actually loads.
- Keep sheet tagging intact: the PDF keywords must include `label-sheets-output` and `per-page:N`, because sheet splitting depends on them.
- Labels are laid out on A4 with a 2 × 4 or 2 × 5 grid. Cell sizes come from `grid()`. Change layout only in that function and the cut-line code, which must use the same numbers.
- Cut lines are drawn at gutter midpoints, one line per gutter, dotted. Outer lines sit half a gutter outside the grid.

## Testing

- Serve locally with `python3 -m http.server 8000` from the repository folder, then open http://localhost:8000 in Chrome.
- Test with: one label PDF, several label PDFs together, a generated sheet used as input, 8 and 10 per page, and cut lines on and off.
- Check the downloaded PDF, not only the preview. Confirm text is selectable.
- Console warnings about microtasks or `docBaseUrl` from pdf.js are harmless.

## Known issues

- The `bb` bug was fixed: `embedPage` objects have no `boundingBox`, so coordinates come from the source page instead.
- Labels without a clear bordered frame are skipped and reported in the status message.
- Not yet tested on
