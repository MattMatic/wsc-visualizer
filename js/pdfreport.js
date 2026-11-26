// PDF report of the differences
// github.com/MattMatic
//
// Builds a print-only page (vector SVG) and opens the print dialog ("Save as PDF").
// Uses the globals of index.html: wscDiffs, wscFile, tolerance, fontBuffer, hbs, isFail(), buildRendering()

const REPORT_MM_PER_UNIT = 0.012;   // drawing scale: 1 em (1000 units) = 12 mm; wide words shrink to fit their column

const REPORT_CSS = `
#divReport { display: none; }
@page { size: A4 landscape; margin: 10mm; }
@media print {
  html, body { background: white !important; margin: 0 !important; overflow: visible !important; }
  body.printReport { font-size: 0; }   /* hides loose text in the page body, e.g. the date stamp */
  body.printReport > * { display: none !important; }
  body.printReport > #divReport { display: block !important; }
  #divReport { -webkit-print-color-adjust: exact; print-color-adjust: exact; font-size: 9pt; }
  #divReport h1 { font-size: 15pt; margin: 0 0 2mm 0; }
  #divReport .entry { break-inside: avoid; border-top: 1px solid #888; margin-top: 3mm; padding-top: 1mm; }
  #divReport .head { display: flex; justify-content: space-between; align-items: baseline; }
  #divReport .word { font-family: "REPORT_FONT"; font-size: 18pt; }
  #divReport .cols { display: flex; gap: 3mm; align-items: flex-start; }
  #divReport .col { flex: 1 1 0; min-width: 0; }
  #divReport .col svg { display: block; max-width: 100%; height: auto; }
  #divReport .name { font-weight: bold; }
  #divReport .table { font-family: 'Consolas', monospace; font-size: 6.5pt; white-space: nowrap; }
  #divReport .table .gdIndex { min-width: 8.5mm; }
  #divReport .failed .name { background: #fcc; }
}`;

function reportEscape(txt) {
  return String(txt ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* The engines shown by the viewer, for one entry (same choice of reference as showRenderingAll) */
function reportEngines(entry) {
  const dwKey = entry.dw ? 'dw' : (entry.dn ? 'dn' : null);
  const ref = entry.hb ?? entry.dw ?? entry.dn ?? entry.ct;
  const list = [];
  if (entry.hb) list.push({ name: 'HarfBuzz',    key: 'hb', data: entry.hb,     ref: entry.hb });
  if (dwKey)    list.push({ name: 'DirectWrite', key: dwKey, data: entry[dwKey], ref: ref });
  if (entry.us) list.push({ name: 'Uniscribe',   key: 'us', data: entry.us,     ref: ref });
  if (entry.ct) list.push({ name: 'Core Text',   key: 'ct', data: entry.ct,     ref: ref });
  return list;
}

/* One viewBox for all engines of a word, so the drawings line up and share a scale */
function reportViewBox(renderings) {
  let xl = 0, xh = 0, yl = -200, yh = 200;
  for (const r of renderings) {
    xl = Math.min(xl, r.width); xh = Math.max(xh, r.width);
    r.glyphs.forEach((g, i) => {
      const ext = hbs.glyphToRelativeJson(g.g).ext;
      xl = Math.min(xl, r.xs[i] + ext.xl);
      xh = Math.max(xh, r.xs[i] + ext.xh);
      yl = Math.min(yl, -g.dy - ext.yh);   // SVG y runs downwards
      yh = Math.max(yh, -g.dy - ext.yl);
    });
  }
  const pad = 120;
  return { x: xl - pad, y: yl - pad, w: xh - xl + 2 * pad, h: yh - yl + 2 * pad };
}

function reportEntry(index, ordinal, tables) {
  const entry = wscDiffs[index];
  const engines = reportEngines(entry);
  const renderings = engines.map((e) => buildRendering(e.data, e.ref, e.key));
  const box = reportViewBox(renderings);
  const cols = engines.map((e, i) => {
    const r = renderings[i];
    return `<div class='col${r.failed && e.data !== e.ref ? ' failed' : ''}'><div class='name'>${e.name}</div>` +
      `<svg xmlns="http://www.w3.org/2000/svg" width="${(box.w * REPORT_MM_PER_UNIT).toFixed(1)}mm" ` +
      `viewBox="${box.x} ${box.y} ${box.w} ${box.h}" style="aspect-ratio:${box.w}/${box.h}">${r.svg}</svg>` +
      (tables ? `<div class='table'>${r.table}</div>` : '') +
      `</div>`;
  });
  return `<div class='entry'><div class='head'><span>Difference ${ordinal} &middot; index ${index + 1}</span>` +
    `<span class='word' dir='auto'>${reportEscape(entry.w)}</span></div><div class='cols'>${cols.join('')}</div></div>`;
}

function reportHeader(first, last, total) {
  const rows = [
    ['Font', `${hbs.getFontFullName() ?? ''} ${hbs.getFontVersion() ?? ''}`],
    ['Source', wscFile?.filename],
    ['Tool', wscDiffs.tool],
    ['Tolerance', tolerance],
    ['Words', `${wscDiffs.length} (${total} different)`],
    ['In this report', `differences ${first} to ${last}`],
  ];
  let legend = '';
  if (cbHighlight.checked) legend = 'Differing glyphs are highlighted.';
  else if (!cbGlyphColors.checked) legend = 'Red: different glyph; blue: different position; magenta: different advance.';
  return `<h1>Shaping Compare differences</h1><div>` +
    rows.filter((r) => r[1] !== undefined && r[1] !== '').map((r) => `<b>${r[0]}:</b> ${reportEscape(r[1])}`).join('<br/>') +
    (legend ? `<br/>${legend}` : '') + `</div>`;
}

function removeReport() {
  document.getElementById('divReport')?.remove();
  document.body.classList.remove('printReport');
}

async function exportReport() {
  if (!wscDiffs?.length) return;
  const fails = [];
  for (let i = 0; i < wscDiffs.length; i++) if (isFail(i)) fails.push(i);
  if (!fails.length) { spanReport.innerText = 'There are no differences to export.'; return; }

  const from = Math.max(1, parseInt(inpReportFrom.value) || 1);
  const max = Math.max(1, parseInt(inpReportMax.value) || 200);
  if (from > fails.length) { spanReport.innerText = `There are only ${fails.length} differences.`; return; }
  const chosen = fails.slice(from - 1, from - 1 + max);
  const last = from + chosen.length - 1;
  if (chosen.length > 1000 && !window.confirm(`${chosen.length} words will make a very large PDF and may take a long time. Continue?`)) return;

  btnReport.disabled = true;
  try {
    removeReport();
    if (!document.getElementById('styleReport')) {
      const style = document.createElement('style');
      style.id = 'styleReport';
      style.textContent = REPORT_CSS;
      document.head.appendChild(style);
    }
    // The word headings use the font under test
    if (fontBuffer) {
      document.fonts.forEach((f) => { if (f.family === 'REPORT_FONT') document.fonts.delete(f); });
      try {
        document.fonts.add(await new FontFace('REPORT_FONT', fontBuffer.slice(0)).load());
      } catch (err) { console.error(err); }
    }

    const parts = [reportHeader(from, last, fails.length)];
    const tables = cbReportTables.checked;
    for (let i = 0; i < chosen.length; i++) {
      parts.push(reportEntry(chosen[i], from + i, tables));
      if ((i & 31) === 31) {
        spanReport.innerText = `Building ${i + 1} / ${chosen.length}`;
        await new Promise((r) => setTimeout(r, 0));   // keep the page alive
      }
    }

    const div = document.createElement('div');
    div.id = 'divReport';
    div.innerHTML = parts.join('');
    document.body.appendChild(div);
    document.body.classList.add('printReport');
    spanReport.innerText = `${chosen.length} of ${fails.length} differences` +
      (last < fails.length ? ` (next batch: from ${last + 1})` : '');

    // the document title is the suggested PDF file name
    const title = document.title;
    document.title = `${(wscFile?.filename || 'shaping').replace(/\.(wsc|dws|cts|ct)\.txt/gi, '')} differences ${from}-${last}`;
    window.addEventListener('afterprint', () => { document.title = title; removeReport(); }, { once: true });
    window.print();
  } finally {
    btnReport.disabled = false;
  }
}
