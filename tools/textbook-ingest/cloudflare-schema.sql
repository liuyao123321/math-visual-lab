CREATE TABLE IF NOT EXISTS textbook (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  page_count INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS textbook_section (
  id TEXT PRIMARY KEY,
  textbook_id TEXT NOT NULL REFERENCES textbook(id),
  title TEXT NOT NULL,
  first_page INTEGER NOT NULL,
  last_page INTEGER NOT NULL,
  UNIQUE(textbook_id, first_page)
) STRICT;

CREATE TABLE IF NOT EXISTS textbook_card (
  id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL REFERENCES textbook_section(id),
  page_start INTEGER NOT NULL,
  page_end INTEGER NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('knowledge','example','exercise')),
  payload TEXT NOT NULL CHECK(json_valid(payload))
) STRICT;

CREATE INDEX IF NOT EXISTS textbook_card_section ON textbook_card(section_id, page_start, id);
