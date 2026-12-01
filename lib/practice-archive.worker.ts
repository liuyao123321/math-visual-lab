import type { PracticeArchive } from "./practice-archive";

export async function listPracticeArchives(): Promise<PracticeArchive[]> { return []; }
export async function readPracticePdf(_id: string): Promise<{ bytes: ArrayBuffer; name: string } | null> { return null; }
