import { publicPracticeArchives } from "./public-practice-archives";

export async function listPracticeArchives() { return publicPracticeArchives; }
export async function readPracticePdf(_id: string): Promise<{ bytes: ArrayBuffer; name: string } | null> { return null; }
