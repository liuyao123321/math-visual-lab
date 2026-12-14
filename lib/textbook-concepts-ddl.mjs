export const textbookConceptId = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const textbookConceptRoles = /** @type {const} */ (["definition", "treatment", "application", "example"]);
export const textbookConceptRelationTypes = /** @type {const} */ (["derived_from", "special_case_of", "uses", "contrasts_with", "generalizes"]);

/** @param {string} term */
export function normalizeConceptTerm(term) {
  return term.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}

export const textbookConceptsDdl = `
CREATE TABLE IF NOT EXISTS textbook_concept (
  id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 80),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
  scope TEXT NOT NULL CHECK(length(trim(scope)) BETWEEN 1 AND 600)
) STRICT;
CREATE TABLE IF NOT EXISTS textbook_concept_alias (
  concept_id TEXT NOT NULL REFERENCES textbook_concept(id) ON DELETE CASCADE,
  term_key TEXT NOT NULL CHECK(length(term_key) BETWEEN 1 AND 120),
  term TEXT NOT NULL CHECK(length(trim(term)) BETWEEN 1 AND 120),
  PRIMARY KEY(concept_id, term_key)
) STRICT;
CREATE INDEX IF NOT EXISTS textbook_concept_alias_term ON textbook_concept_alias(term_key, concept_id);
CREATE TABLE IF NOT EXISTS textbook_concept_card (
  concept_id TEXT NOT NULL REFERENCES textbook_concept(id) ON DELETE CASCADE,
  card_id TEXT NOT NULL REFERENCES textbook_card(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN (${textbookConceptRoles.map((role) => `'${role}'`).join(", ")})),
  rationale TEXT NOT NULL CHECK(length(trim(rationale)) BETWEEN 1 AND 400),
  PRIMARY KEY(concept_id, card_id)
) STRICT;
CREATE INDEX IF NOT EXISTS textbook_concept_card_reference ON textbook_concept_card(card_id, concept_id);
CREATE TABLE IF NOT EXISTS textbook_concept_relation (
  from_id TEXT NOT NULL REFERENCES textbook_concept(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES textbook_concept(id) ON DELETE CASCADE,
  relation TEXT NOT NULL CHECK(relation IN (${textbookConceptRelationTypes.map((type) => `'${type}'`).join(", ")})),
  rationale TEXT NOT NULL CHECK(length(trim(rationale)) BETWEEN 1 AND 400),
  CHECK(from_id <> to_id),
  PRIMARY KEY(from_id, to_id, relation)
) STRICT;
CREATE INDEX IF NOT EXISTS textbook_concept_relation_incoming ON textbook_concept_relation(to_id, from_id, relation);
`;
