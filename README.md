# Label Sheets

Turn shipping-label PDFs into printable A4 sheets with dotted cut lines and scissors markers, so the labels can be cut out at equal sizes.

**Live app:** https://amit0592.github.io/label-sheets/

## Features
- Lays out 8 or 10 labels per A4 page (2 × 4 or 2 × 5 grid).
- Crops each label to its bordered frame.
- Keeps the original vector content, so text stays selectable and barcodes stay sharp when printed.
- Dotted cut guides between labels, with a scissors marker at each horizontal cut.
- Accepts sheets it made earlier as input, so you can re-process them.
- Installable on Android and iPhone as a home-screen app (Progressive Web App).
- Works offline after the first load.

## Privacy

All processing happens in your browser. Uploaded PDFs are never sent to a server, and nothing is stored. The app contains no tracking.

## How to use

1. Open the app and tap **Choose label PDFs**. You can select several files.
2. Choose labels per page (10 or 8).
3. Leave **Add dotted cut lines** ticked if you want cut guides.
4. Tap **Make A4 sheets**.
5. Preview the result and tap **Download PDF**.
6. Print at **Actual size** (or 100%), not "Fit to page", so the cut lines stay accurate.
7. If the installed app seems out of date, tap **Update app (clear old version)** at the bottom of the page.

## Install on your phone

- **Android (Chrome):** menu (⋮) → *Install app* or *Add to Home screen*.
- **iPhone (Safari):** Share → *Add to Home Screen*. Use Safari, since Chrome on iPhone can't install web apps.

## Project files

| File | Purpose |
|---|---|
| `index.html` | Page layout and controls |
| `app-vector.js` | PDF reading, label detection, vector sheet building |
| `manifest.json` | App name, icon and install settings |
| `sw.js` | Offline caching (bump `CACHE` when files change) |
| `icon.svg` | App icon |

## Running locally

Serve the folder with any static server, for example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Limitations

- Label detection looks for the bordered frame. Labels without a clear frame are skipped and listed in the status message.
- Label layout is based on the original PDF's vector content, so very unusual PDFs (scanned images, or PDFs with unusual structure) may not work.
- The preview may not display in every browser. The downloaded PDF is the file to check.
- The preview shows only the first three sheets. Download the PDF to see all of them.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.
