type Position = { entry: string; section?: string };

const key = (book: string) => "mathlab.reading-position.v1:" + book;

export function readReadingPosition(book: string): Position | null {
  try {
    const raw = localStorage.getItem(key(book));
    if (!raw) return null;
    const value = JSON.parse(raw);
    return typeof value?.entry === "string" && (value.section === undefined || typeof value.section === "string")
      ? value : null;
  } catch {
    return null;
  }
}

export function saveReadingPosition(book: string, position: Position) {
  try {
    localStorage.setItem(key(book), JSON.stringify(position));
  } catch {
    // Browsing also works without persistent storage.
  }
}
