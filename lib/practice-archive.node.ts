import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { practiceArchiveCatalogSchema, practicePdfId } from "./practice-archive";

const archivePath = resolve(".local-server/practice-archive");

export async function listPracticeArchives() {
  try {
    const raw = await readFile(resolve(archivePath, "catalog.json"), "utf8");
    return practiceArchiveCatalogSchema.parse(JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function readPracticePdf(id: string) {
  if (!practicePdfId.test(id)) return null;
  const file = (await listPracticeArchives()).flatMap(({ files }) => files).find((item) => item.id === id);
  if (!file) return null;
  try {
    const bytes = await readFile(resolve(archivePath, `${id}.pdf`));
    return { bytes: Uint8Array.from(bytes).buffer, name: file.name };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
