declare module "@practice-archive-store" {
  export function listPracticeArchives(): Promise<import("../lib/practice-archive").PracticeArchive[]>;
  export function readPracticePdf(id: string): Promise<{ bytes: ArrayBuffer; name: string } | null>;
}
