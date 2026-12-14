export const textbookRelationTypes = /** @type {const} */ ([
  "requires", "uses", "application", "special_case_of", "generalizes", "alternative_to",
  "contrasts_with", "parallel_treatment", "illustrates", "counterexample_to_converse",
]);

export const textbookRelationBases = /** @type {const} */ (["checked_card_content", "existing_tutor", "existing_reader"]);

/** @param {string} alias SQL table alias supplied by the application. */
export const publishedTextbookCard = (alias) => `json_extract(${alias}.payload, '$.reviewStatus') IN ('source_checked', 'teacher_reviewed')
  AND json_extract(${alias}.payload, '$.source.kind') IN ('textbook_pdf', 'textbook_docx')`;

export const textbookRelationsDdl = `
CREATE TABLE IF NOT EXISTS textbook_relation (
  from_card_id TEXT NOT NULL REFERENCES textbook_card(id) ON DELETE CASCADE,
  to_card_id TEXT NOT NULL REFERENCES textbook_card(id) ON DELETE CASCADE,
  relation TEXT NOT NULL CHECK(relation IN (${textbookRelationTypes.map((type) => `'${type}'`).join(", ")})),
  basis TEXT NOT NULL CHECK(basis IN (${textbookRelationBases.map((basis) => `'${basis}'`).join(", ")})),
  rationale TEXT CHECK(rationale IS NULL OR length(trim(rationale)) BETWEEN 1 AND 1000),
  CHECK(from_card_id <> to_card_id),
  CHECK(basis <> 'checked_card_content' OR rationale IS NOT NULL),
  PRIMARY KEY(from_card_id, to_card_id, relation)
) STRICT;
CREATE INDEX IF NOT EXISTS textbook_relation_incoming ON textbook_relation(to_card_id, from_card_id, relation);
`;

export const textbookRelationUpsert = `ON CONFLICT(from_card_id, to_card_id, relation) DO UPDATE SET
  basis=excluded.basis, rationale=excluded.rationale
  WHERE (excluded.basis='checked_card_content' OR textbook_relation.basis<>'checked_card_content')
    AND (textbook_relation.basis IS NOT excluded.basis OR textbook_relation.rationale IS NOT excluded.rationale)`;
