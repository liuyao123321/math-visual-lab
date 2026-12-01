// Coordinates are normalized against the rendered PDF page, with origin at top left.
const clamp = (x) => Math.max(0, Math.min(1, x));
const median = (xs) => { const sorted = [...xs].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)]; };
const union = (boxes) => ({
  x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)),
});
const normalize = (b, width, height) => {
  const box = { x0: clamp(b.x0 / width), y0: clamp(b.y0 / height), x1: clamp(b.x1 / width), y1: clamp(b.y1 / height) };
  return Object.values(box).every(Number.isFinite) && box.x1 > box.x0 && box.y1 > box.y0 ? box : undefined;
};
const midY = (b) => (b.y0 + b.y1) / 2;
const han = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const compactHan = (text) => text.trim().replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, "");

export function ocrRows(data, width, height, left = 0) {
  const pageBox = (box) => normalize({ ...box, x0: box.x0 + left, x1: box.x1 + left }, width, height);
  return (data.blocks ?? []).flatMap((block, index) => block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) => {
    const box = pageBox(line.bbox);
    const words = line.words.flatMap((word) => {
      const measured = pageBox(word.bbox);
      return measured && word.text.trim() ? [{ text: word.text.trim(), box: measured }] : [];
    });
    if (!box || !line.text.trim()) return [];
    // Repeatedly joining a sidebar to a left text line obscures the reading order.
    // Split only an observed, unusually wide gutter in a left-to-right line.
    const gap = paragraph.is_ltr === false ? -1 : words.findIndex((word, i) => i > 0 &&
      words[i - 1].box.x1 < .66 && word.box.x0 >= .53 && word.box.x0 - words[i - 1].box.x1 >= .105);
    if (gap > 0) return [words.slice(0, gap), words.slice(gap)].map((span) => ({
      text: joinWords(span), box: union(span.map((word) => word.box)), group: index, words: span,
    }));
    return [{ text: compactHan(line.text), box, group: index, words }];
  })));
}

function joinWords(words) {
  return words.reduce((previous, { text }) => previous && han.test(previous.at(-1)) && han.test(text[0])
    ? previous + text : [previous, text].filter(Boolean).join(" "), "");
}

export function pdfTextRows(items, viewport, transform) {
  const rows = [];
  let words = [], baseline, fontHeight;
  function flush() {
    if (!words.length) return;
    const boxes = words.flatMap(({ box }) => box ? [box] : []);
    rows.push({ text: joinWords(words), ...(boxes.length ? { box: union(boxes) } : {}), words });
    words = []; baseline = undefined; fontHeight = undefined;
  }
  for (const item of items) {
    if (!("str" in item)) continue;
    const text = item.str.trim();
    if (text) {
      const matrix = transform(viewport.transform, item.transform);
      const [a, b, c, d, x, y] = matrix;
      const h = Math.hypot(c, d), w = item.width * viewport.scale;
      // Only export boxes for ordinary horizontal, left-to-right text.
      // Vertical/RTL content is retained but its offsets must not be guessed.
      const horizontal = h > 0 && a > 0 && Math.abs(b) < h * .07 && Math.abs(c) < h * .07 && item.dir === "ltr";
      const box = horizontal ? normalize({ x0: x, x1: x + w, y0: y - .82 * h, y1: y + .18 * h }, viewport.width, viewport.height) : undefined;
      if (words.length && box && baseline !== undefined && Math.abs(baseline - y) > .63 * Math.max(h, fontHeight ?? h)) flush();
      if (!words.length && box) { baseline = y; fontHeight = h; }
      words.push({ text, ...(box ? { box } : {}) });
    }
    if (item.hasEOL) flush();
  }
  flush();
  return rows;
}

// Labels are accepted verbatim after normalizing width and whitespace, never by
// turning lookalikes (O/0, l/1) into digits. Hyphenated identifiers are retained.
function labelOf(text) {
  return text.normalize("NFKC").replace(/[．·]/g, ".").replace(/\s/g, "")
    .match(/^\((\d{1,3}(?:[.-]\d{1,3}){1,3})\)$/)?.[1];
}

function markersInRow(row, gutter) {
  const result = [];
  const words = row.words ?? [];
  for (let end = 0; end < words.length; end++) {
    for (let start = end; start >= Math.max(0, end - 5); start--) {
      const span = words.slice(start, end + 1);
      if (span.some((word) => !word.box) || span[0].box.x0 < gutter) continue;
      const label = labelOf(span.map((word) => word.text).join(""));
      if (!label) continue;
      // A right-side number embedded in a paragraph is a reference, not an anchor.
      if (words.slice(end + 1).some((word) => word.box && word.box.x0 >= span[0].box.x0)) break;
      result.push({ label, box: union(span.map((word) => word.box)) });
      break;
    }
  }
  if (!result.length && row.box && row.box.x0 >= gutter && labelOf(row.text)) result.push({ label: labelOf(row.text), box: row.box });
  return result;
}

const mathSignal = /[=≈≠≤≥∫∑∏√∂∇∞±×÷→^]|(?:lim|sin|cos|tan|log|exp|det)\s*[(\w]|[α-ωΑ-Ω]/u;

export function findFormulaRegions(page, rows, marginRows = []) {
  const positioned = rows.filter((row) => row.box);
  const size = median(positioned.map(({ box }) => box.y1 - box.y0)) || .016;
  const output = [];
  const markers = [
    ...positioned.flatMap((row) => markersInRow(row, .70).map((marker) => ({ ...marker, origin: "page" }))),
    ...marginRows.flatMap((row) => markersInRow(row, .74).map((marker) => ({ ...marker, origin: "margin" }))),
  ].sort((a, b) => midY(a.box) - midY(b.box));
  for (const marker of markers) {
    const duplicate = output.find(({ equationNumber, labelBox }) => equationNumber === marker.label && Math.abs(midY(labelBox) - midY(marker.box)) < size);
    if (duplicate) {
      if (!duplicate.signals.includes(marker.origin)) duplicate.signals.push(marker.origin);
      continue;
    }
    const center = midY(marker.box);
    const near = positioned.filter((row) => row.box.x0 < marker.box.x0 &&
      Math.abs(midY(row.box) - center) < Math.max(size * 1.15, .018)).slice(0, 8);
    const diagram = near.filter((row) => !han.test(row.text));
    const formula = diagram.length ? diagram : near.filter((row) => mathSignal.test(row.text));
    // Pad vertically for stacked fractions/symbols. This is a *review window*,
    // not a claim that the exact typeset formula bounds were recognized.
    output.push({ status: "needs_review", equationNumber: marker.label, labelBox: marker.box,
      reviewBox: { x0: Math.min(.075, ...formula.map((row) => row.box.x0)), x1: clamp(marker.box.x1 + .025),
        y0: clamp(marker.box.y0 - Math.max(.022, 1.3 * size)), y1: clamp(marker.box.y1 + Math.max(.022, 1.3 * size)) },
      blockIds: near.map((row) => row.id).filter(Boolean), signals: [marker.origin],
      textHint: near.map((row) => row.text).join("\n").slice(0, 1200),
    });
  }
  const mathRows = [];
  for (const row of positioned) {
    const { box, text } = row;
    if (box.x0 < .15 || box.x0 > .66 || box.y0 < .066 || box.y1 > .95 || box.x1 - box.x0 > .64 ||
      text.length > 180 ||
      output.some((entry) => entry.labelBox && Math.abs(midY(entry.labelBox) - midY(box)) < Math.max(size * 1.3, .023))) continue;
    const strong = !han.test(text) && mathSignal.test(text);
    // Low-trust rescue for fragmented displayed mathematics. A narrow OCR
    // row away from the paragraph margin is useful if it stacks with peers.
    const stackSeed = box.x0 >= .245 && box.x0 <= .57 && box.x1 <= .795 && box.x1 - box.x0 >= .055 &&
      (text.match(/\p{Script=Han}/gu) ?? []).length <= Math.min(4, text.length * .28) &&
      /[\dA-Za-z()[\]+\-]/.test(text);
    if (strong || stackSeed) mathRows.push({ ...row, strong });
  }
  mathRows.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
  const clusters = [];
  for (const row of mathRows) {
    const last = clusters.at(-1);
    if (last && row.box.y0 - last.box.y1 < Math.min(.017, size * .76) &&
      Math.min(last.box.x1, row.box.x1) - Math.max(last.box.x0, row.box.x0) >= .018 &&
      Math.max(last.box.y1, row.box.y1) - last.box.y0 < .10) {
      last.rows.push(row);
      last.box = union([last.box, row.box]);
    } else clusters.push({ box: row.box, rows: [row] });
  }
  for (const { box, rows: matches } of clusters) {
    const strong = matches.some((row) => row.strong);
    if (!strong && matches.length < 2) continue;
    output.push({ status: "needs_review", reviewBox: {
      x0: clamp(box.x0 - .035), x1: clamp(box.x1 + .035),
      // OCR can omit parts of the denominator and the outer bracket of a
      // matrix. Keep an extra line of context for the human crop.
      y0: clamp(box.y0 - Math.max(.014, .85 * size)), y1: clamp(box.y1 + Math.max(.022, 1.05 * size)),
    }, blockIds: matches.map((row) => row.id).filter(Boolean),
    signals: [strong ? "math-layout" : "stacked-layout"], textHint: matches.map((row) => row.text).join("\n").slice(0, 1200) });
  }
  return output.sort((a, b) => a.reviewBox.y0 - b.reviewBox.y0 || a.reviewBox.x0 - b.reviewBox.x0)
    .map((entry, index) => ({ id: "p" + page + "-f" + (index + 1), ...entry }));
}

export function useOcr(rows) {
  const chars = rows.map((row) => row.text).join("").replace(/\s/g, "");
  // A page number or broken hidden OCR layer is not enough to suppress OCR.
  const damaged = (chars.match(/[\uFFFD\u0000-\u0008\uE000-\uF8FF]/g) ?? []).length;
  return chars.length < 24 || damaged >= 2 && damaged / chars.length > .04;
}
