export function formulaReview(pages, drafts = []) {
  const byBlock = new Map();
  for (const draft of drafts) for (const id of draft.blockIds) {
    const ids = byBlock.get(id) ?? new Set();
    ids.add(draft.key);
    byBlock.set(id, ids);
  }
  const coverage = { pages: pages.length, pagesWithLayout: 0, legacyPages: 0, pagesNeedingReview: 0, numbered: 0, unnumbered: 0 };
  const items = pages.map((page) => {
    if (page.layoutVersion === 2) coverage.pagesWithLayout++;
    else coverage.legacyPages++;
    if (page.status !== "extracted" || page.layoutWarnings?.length) coverage.pagesNeedingReview++;
    const formulas = (page.formulaRegions ?? []).map((formula) => {
      if (formula.equationNumber) coverage.numbered++;
      else coverage.unnumbered++;
      const draftKeys = [...new Set(formula.blockIds.flatMap((id) => [...(byBlock.get(id) ?? [])]))];
      return { ...formula, draftKeys };
    });
    return { pageNumber: page.number, extractionStatus: page.status, method: page.method, hasLayout: page.layoutVersion === 2,
      warnings: [...(page.layoutWarnings ?? []), ...(page.issue ? [page.issue] : [])], formulas };
  });
  const numberingWarnings = [];
  const numbered = items.flatMap((page) => page.formulas
    .filter((item) => item.equationNumber).map((item) => ({ page: page.pageNumber, label: item.equationNumber })));
  for (let i = 1; i < numbered.length; i++) {
    const before = numbered[i - 1], after = numbered[i];
    const a = /^(.*[.-])(\d+)$/.exec(before.label), b = /^(.*[.-])(\d+)$/.exec(after.label);
    if (!a || !b || a[1] !== b[1] || after.page - before.page > 1) continue;
    const distance = Number(b[2]) - Number(a[2]);
    if (distance > 1 || distance <= 0) numberingWarnings.push({
      from: before, to: after, reason: distance > 1 ? "possible_gap" : "possible_duplicate_or_order",
    });
  }
  return { summary: coverage, numberingWarnings, pages: items };
}
