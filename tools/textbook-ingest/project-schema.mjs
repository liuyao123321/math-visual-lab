import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

// Load the project's actual Zod schema, including its extensionless TS imports.
const require = createRequire(import.meta.url);
const previous = require.extensions[".ts"];
require.extensions[".ts"] = (module, filename) => {
  const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(compiled.outputText, filename);
};
let schema;
let formatting;
let practice;
try {
  schema = require("../../lib/rag/schema.ts");
  formatting = require("../../lib/formula.ts");
  practice = require("../../lib/imported-practice.ts");
} finally {
  if (previous) require.extensions[".ts"] = previous;
  else delete require.extensions[".ts"];
}

export const { corpusSchema, knowledgeCardSchema, evidenceCardSchema } = schema;
export const { mathFormattingError } = formatting;
export const { importedPracticeSchema } = practice;
export const { importedMultipleChoicePracticeSchema } = practice;
