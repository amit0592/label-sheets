const { PDFDocument, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } = PDFLib;
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";

const A4_W = 595.28, A4_H = 841.89;     // points
const MARGIN = 20, GUTTER = 8, COLS = 2;
const DETECT_SCALE = 2;                  // render scale used only to find borders
const DARK = 110;
const CUT_COLOR = rgb(0.5, 0.5, 0.5);
const SHEET_TAG = "label-sheets-output";

const el = id => document.getElementById(id);
const log = msg => { el("status").textContent = msg; };

function grid(perPage) {
  const rows = perPage / COLS;
  const cellW = (A4_W - 2 * MARGIN - (COLS - 1) * GUTTER) / COLS;
  const cellH = (A4_H - 2 * MARGIN - (rows - 1) * GUTTER) / rows;
  return { rows, cellW, cellH };
}

async function renderPage(page, scale) {
  const vp = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
  return canvas;
}

// Finds the label frame in canvas pixels. Returns null if there is no frame.
function findFrame(canvas) {
  const W = canvas.width, H = canvas.height;
  const px = canvas.getContext("2d").getImageData(0, 0, W, H).data;
  const rowDark = new Uint32Array(H);
  const colDark = new Uint32Array(W);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (px[(y * W + x) * 4] < DARK) { rowDark[y]++; colDark[x]++; }
    }
  }
  const rows = [], cols = [];
  for (let y = 0; y < H; y++) if (rowDark[y] >= W * 0.6) rows.push(y);
  for (let x = 0; x < W; x++) if (colDark[x] >= H * 0.5) cols.push(x);
  if (rows.length < 2 || cols.length < 2) return null;
  return { x0: cols[0], x1: cols[cols.length - 1], y0: rows[0], y1: rows[rows.length - 1] };
}

// Finds label frames on a PDF page, in points relative to the page's top-left.
// If cell is given (points, top-left origin), only that area is searched.
async function detectFrames(page, cell = null) {
  const canvas = await renderPage(page, DETECT_SCALE);
  const s = DETECT_SCALE;

  if (!cell) {
    const f = findFrame(canvas);
    if (!f) return [];
    return [{
      left: f.x0 / s - 1, top: f.y0 / s - 1,
      right: (f.x1 + 1) / s + 1, bottom: (f.y1 + 1) / s + 1,
    }];
  }

  const sx = Math.max(0, Math.floor(cell.left * s));
  const sy = Math.max(0, Math.floor(cell.top * s));
  const sw = Math.min(canvas.width - sx, Math.ceil((cell.right - cell.left) * s));
  const sh = Math.min(canvas.height - sy, Math.ceil((cell.bottom - cell.top) * s));
  if (sw <= 0 || sh <= 0) return [];

  const sub = document.createElement("canvas");
  sub.width = sw;
  sub.height = sh;
  sub.getContext("2d").drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  const f = findFrame(sub);
  if (!f) return [];
  return [{
    left: (sx + f.x0) / s - 1, top: (sy + f.y0) / s - 1,
    right: (sx + f.x1 + 1) / s + 1, bottom: (sy + f.y1 + 1) / s + 1,
  }];
}

// Returns the perPage value for our own sheets, or null for other PDFs.
async function readSheetPerPage(pdf) {
  const { info } = await pdf.getMetadata();
  const kw = (info && info.Keywords) || "";
  if (!kw.includes(SHEET_TAG)) return null;
  const m = kw.match(/per-page:(\d+)/);
  return m ? Number(m[1]) : null;
}

// Cell rectangles of one of our sheets, in points (top-left origin).
function cellRectsPts(perPage) {
  const { cellW, cellH } = grid(perPage);
  const cells = [];
  for (let j = 0; j < perPage; j++) {
    const r = Math.floor(j / COLS), c = j % COLS;
    const x0 = MARGIN + c * (cellW + GUTTER);
    const y0 = MARGIN + r * (cellH + GUTTER);
    cells.push({ left: x0, top: y0, right: x0 + cellW, bottom: y0 + cellH });
  }
  return cells;
}

// Each label is recorded as a box in the source PDF's own user space
// (bottom-left origin), plus the file and page it came from.
async function extractLabels(files) {
  const labels = [], skipped = [], sources = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    sources.push(bytes);
    const fi = sources.length - 1;

    const pdf = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
    const sheetPerPage = await readSheetPerPage(pdf);

    for (let p = 1; p <= pdf.numPages; p++) {
      log(`Reading ${file.name}, page ${p} of ${pdf.numPages}...`);
      const page = await pdf.getPage(p);
      const [vx0, vy0, vx1, vy1] = page.view;

      let boxes = [];
      if (sheetPerPage) {
        for (const cell of cellRectsPts(sheetPerPage)) {
          boxes.push(...await detectFrames(page, cell));
        }
      } else {
        boxes = await detectFrames(page);
      }

      if (!boxes.length) { skipped.push(`${file.name} p${p}`); continue; }

      for (const b of boxes) {
        labels.push({
          fi, pi: p - 1,
          X0: vx0 + b.left,
          X1: vx0 + b.right,
          Y0: vy1 - b.bottom,
          Y1: vy1 - b.top,
        });
      }
    }
  }
  return { labels, skipped, sources };
}

// Draws a small pair of scissors at (x, y), in top-left-origin coordinates.
function drawScissors(page, x, y) {
  const loopR = 2.5;
  page.drawCircle({ x: x + 2, y: A4_H - (y + 3), size: loopR, borderColor: CUT_COLOR, borderWidth: 0.8 });
  page.drawCircle({ x: x + 2, y: A4_H - (y - 3), size: loopR, borderColor: CUT_COLOR, borderWidth: 0.8 });
  page.drawLine({ start: { x: x + 4, y: A4_H - (y + 2) }, end: { x: x + 10, y: A4_H - (y - 4) },
    thickness: 0.8, color: CUT_COLOR });
  page.drawLine({ start: { x: x + 4, y: A4_H - (y - 2) }, end: { x: x + 10, y: A4_H - (y + 4) },
    thickness: 0.8, color: CUT_COLOR });
}

function drawCuts(page, rows, cellW, cellH) {
  const half = GUTTER / 2;
  const left = MARGIN - half, right = A4_W - MARGIN + half;
  const top = MARGIN - half, bottom = A4_H - MARGIN + half;

  const xs = [left];
  for (let c = 0; c < COLS - 1; c++) xs.push(MARGIN + (c + 1) * cellW + (c + 0.5) * GUTTER);
  xs.push(right);

  const ys = [top];
  for (let r = 0; r < rows - 1; r++) ys.push(MARGIN + (r + 1) * cellH + (r + 0.5) * GUTTER);
  ys.push(bottom);

  const dash = { dashArray: [3, 3], dashPhase: 0, thickness: 0.6, color: CUT_COLOR };
  for (const x of xs) {
    page.drawLine({ start: { x, y: A4_H - top }, end: { x, y: A4_H - bottom }, ...dash });
  }
  for (const y of ys) {
    page.drawLine({ start: { x: left, y: A4_H - y }, end: { x: right, y: A4_H - y }, ...dash });
    drawScissors(page, left - 14, y);
  }
}

// Places each label as vector content: the source page is drawn, clipped to the label's
// box, so only that label shows inside its cell.
async function buildSheets(labels, sources, perPage, withCuts) {
  const { rows, cellW, cellH } = grid(perPage);

  const out = await PDFDocument.create();
  out.setTitle("Label sheets");
  out.setKeywords([SHEET_TAG, `per-page:${perPage}`]);

  const srcDocs = [];
  for (const b of sources) srcDocs.push(await PDFDocument.load(b.slice(0), { ignoreEncryption: true }));

  const embedCache = new Map();
  async function getEmbedded(fi, pi) {
    const key = `${fi}:${pi}`;
    if (!embedCache.has(key)) {
      embedCache.set(key, await out.embedPage(srcDocs[fi].getPage(pi)));
    }
    return embedCache.get(key);
  }

  for (let start = 0; start < labels.length; start += perPage) {
    const page = out.addPage([A4_W, A4_H]);
    const slice = labels.slice(start, start + perPage);

    for (let j = 0; j < slice.length; j++) {
      const L = slice[j];
      const emb = await getEmbedded(L.fi, L.pi);

      const r = Math.floor(j / COLS), c = j % COLS;
      const cellX = MARGIN + c * (cellW + GUTTER);
      const cellTop = MARGIN + r * (cellH + GUTTER);

      const bw = L.X1 - L.X0, bh = L.Y1 - L.Y0;
      const s = Math.min(cellW / bw, cellH / bh);

      // Where the label box lands on the A4 page (bottom-left origin).
      const boxLeft = cellX + (cellW - bw * s) / 2;
      const boxBottom = A4_H - (cellTop + (cellH - bh * s) / 2 + bh * s);

      // The embedded page's origin is at (0, 0) in its own user space.
      const drawX = boxLeft - L.X0 * s;
      const drawY = boxBottom - L.Y0 * s;

      page.pushOperators(
        pushGraphicsState(),
        rectangle(boxLeft, boxBottom, bw * s, bh * s),
        clip(),
        endPath(),
      );
      page.drawPage(emb, { x: drawX, y: drawY, xScale: s, yScale: s });
      page.pushOperators(popGraphicsState());
    }

    if (withCuts) drawCuts(page, rows, cellW, cellH);
  }
  return out.save();
}

// Shows the first few sheets as canvases on the page, so it works in every mobile browser.
async function showPreview(bytes) {
  const holder = el("preview");
  holder.innerHTML = "";
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
  const count = Math.min(pdf.numPages, 3);   // first 3 sheets only, to keep it light
  for (let p = 1; p <= count; p++) {
    const page = await pdf.getPage(p);
    const canvas = await renderPage(page, 1.5);
    holder.appendChild(canvas);
  }
  if (pdf.numPages > count) {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = `Showing first ${count} of ${pdf.numPages} sheets. Download to see all.`;
    holder.appendChild(note);
  }
}

el("build").addEventListener("click", async () => {
  const files = [...el("files").files];
  if (!files.length) return log("Choose at least one PDF.");
  el("build").disabled = true;
  try {
    const { labels, skipped, sources } = await extractLabels(files);
    if (!labels.length) return log("No labels found. Check that these are the label PDFs.");
    log(`Building sheets for ${labels.length} labels...`);
    const bytes = await buildSheets(labels, sources, Number(el("perPage").value), el("cuts").checked);

    log("Preparing preview...");
    await showPreview(bytes);

    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const dl = el("download");
    dl.href = url;
    dl.download = `labels-a4-${new Date().toISOString().slice(0, 10)}.pdf`;
    dl.classList.remove("hidden");
    log(`Done: ${labels.length} labels.` +
        (skipped.length ? `\nSkipped (no frame found): ${skipped.join(", ")}` : ""));
  } catch (e) {
    log("Error: " + e.message);
  } finally {
    el("build").disabled = false;
  }
});
