const { PDFDocument, rgb } = PDFLib;
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";

const A4_W = 595.28, A4_H = 841.89;     // points
const MARGIN = 20, GUTTER = 8, COLS = 2;
const RENDER_SCALE = 3;                  // about 216 dpi
const DARK = 110;                        // pixel value below this counts as black
const CUT_COLOR = rgb(0.5, 0.5, 0.5);
const SHEET_TAG = "label-sheets-output"; // stored in the PDF keywords of our own sheets

const el = id => document.getElementById(id);
const log = msg => { el("status").textContent = msg; };

function grid(perPage) {
  const rows = perPage / COLS;
  const cellW = (A4_W - 2 * MARGIN - (COLS - 1) * GUTTER) / COLS;
  const cellH = (A4_H - 2 * MARGIN - (rows - 1) * GUTTER) / rows;
  return { rows, cellW, cellH };
}

async function renderPage(page) {
  const vp = page.getViewport({ scale: RENDER_SCALE });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
  return canvas;
}

// The label frame is the set of rows and columns that are mostly black.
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

// Copies the rectangle f (in canvas pixels) out of src, with pad pixels of extra space.
function cropCanvas(src, f, pad = 3) {
  const x = Math.max(0, Math.floor(f.x0) - pad), y = Math.max(0, Math.floor(f.y0) - pad);
  const w = Math.min(src.width, Math.ceil(f.x1) + pad) - x;
  const h = Math.min(src.height, Math.ceil(f.y1) + pad) - y;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d").drawImage(src, x, y, w, h, 0, 0, w, h);
  return out;
}

function dataUrlToBytes(url) {
  const bin = atob(url.split(",")[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function toLabel(canvas) {
  return {
    bytes: dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.92)),
    w: canvas.width,
    h: canvas.height,
  };
}

// Returns the perPage value if this PDF is one of our own sheets, otherwise null.
async function readSheetPerPage(pdf) {
  const { info } = await pdf.getMetadata();
  const kw = (info && info.Keywords) || "";
  if (!kw.includes(SHEET_TAG)) return null;
  const m = kw.match(/per-page:(\d+)/);
  return m ? Number(m[1]) : null;
}

// Pixel rectangles of each grid cell on a rendered sheet, in reading order.
function cellRectsPx(perPage) {
  const { cellW, cellH } = grid(perPage);
  const cells = [];
  for (let j = 0; j < perPage; j++) {
    const r = Math.floor(j / COLS), c = j % COLS;
    const x0 = MARGIN + c * (cellW + GUTTER);
    const y0 = MARGIN + r * (cellH + GUTTER);
    cells.push({
      x0: x0 * RENDER_SCALE, y0: y0 * RENDER_SCALE,
      x1: (x0 + cellW) * RENDER_SCALE, y1: (y0 + cellH) * RENDER_SCALE,
    });
  }
  return cells;
}

// Splits one of our sheets back into labels, one per filled cell.
async function splitSheet(page, perPage) {
  const canvas = await renderPage(page);
  const labels = [];
  for (const cell of cellRectsPx(perPage)) {
    const cellCanvas = cropCanvas(canvas, cell, 0);  // exact cell, so cut lines are excluded
    const frame = findFrame(cellCanvas);
    if (!frame) continue;                            // empty slot on the last page
    labels.push(toLabel(cropCanvas(cellCanvas, frame)));
  }
  return labels;
}

async function extractLabels(files) {
  const labels = [], skipped = [];
  for (const file of files) {
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const sheetPerPage = await readSheetPerPage(pdf);
    for (let p = 1; p <= pdf.numPages; p++) {
      log(`Reading ${file.name}, page ${p} of ${pdf.numPages}...`);
      const page = await pdf.getPage(p);

      if (sheetPerPage) {
        const parts = await splitSheet(page, sheetPerPage);
        if (!parts.length) skipped.push(`${file.name} p${p}`);
        labels.push(...parts);
        continue;
      }

      const canvas = await renderPage(page);
      const frame = findFrame(canvas);
      if (!frame) { skipped.push(`${file.name} p${p}`); continue; }
      labels.push(toLabel(cropCanvas(canvas, frame)));
    }
  }
  return { labels, skipped };
}

// Draws a small pair of scissors (two loops and two crossed blades) at (x, y).
function drawScissors(page, x, y) {
  const loopR = 2.5;
  page.drawCircle({ x: x + 2, y: y + 3, size: loopR, borderColor: CUT_COLOR, borderWidth: 0.8 });
  page.drawCircle({ x: x + 2, y: y - 3, size: loopR, borderColor: CUT_COLOR, borderWidth: 0.8 });
  page.drawLine({ start: { x: x + 4, y: y + 2 }, end: { x: x + 10, y: y - 4 },
    thickness: 0.8, color: CUT_COLOR });
  page.drawLine({ start: { x: x + 4, y: y - 2 }, end: { x: x + 10, y: y + 4 },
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
    drawScissors(page, left - 14, A4_H - y);
  }
}

async function buildSheets(labels, perPage, withCuts) {
  const { rows, cellW, cellH } = grid(perPage);

  const doc = await PDFDocument.create();
  doc.setTitle("Label sheets");
  doc.setKeywords([SHEET_TAG, `per-page:${perPage}`]);

  const images = [];
  for (const l of labels) images.push(await doc.embedJpg(l.bytes));

  for (let start = 0; start < images.length; start += perPage) {
    const page = doc.addPage([A4_W, A4_H]);
    images.slice(start, start + perPage).forEach((img, j) => {
      const r = Math.floor(j / COLS), c = j % COLS;
      const cellX = MARGIN + c * (cellW + GUTTER);
      const cellTop = MARGIN + r * (cellH + GUTTER);
      const s = Math.min(cellW / img.width, cellH / img.height);
      const w = img.width * s, h = img.height * s;
      const x = cellX + (cellW - w) / 2;
      const yTop = cellTop + (cellH - h) / 2;
      page.drawImage(img, { x, y: A4_H - yTop - h, width: w, height: h });
    });
    if (withCuts) drawCuts(page, rows, cellW, cellH);
  }
  return doc.save();
}

el("build").addEventListener("click", async () => {
  const files = [...el("files").files];
  if (!files.length) return log("Choose at least one PDF.");
  el("build").disabled = true;
  try {
    const { labels, skipped } = await extractLabels(files);
    if (!labels.length) return log("No labels found. Check that these are the label PDFs.");
    log(`Building sheets for ${labels.length} labels...`);
    const bytes = await buildSheets(labels, Number(el("perPage").value), el("cuts").checked);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    el("preview").src = url;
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