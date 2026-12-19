import { patchCoordinates } from "@mattbusel/throng-review/coordinates";
import type { Diagnostic } from "vscode";

export function changedViolations(patch: string, diagnostics: readonly Diagnostic[]) {
  const added = new Set<number>();
  for (const row of patchCoordinates(patch)) {
    if (row.type === "added") added.add(row.newLine - 1);
  }
  return diagnostics
    .filter(({ source, range }) => source?.toLowerCase() === "ruff" && added.has(range.start.line))
    .sort((a, b) => a.range.start.line - b.range.start.line)
    .map(({ message, code, range }) => ({
      label: message,
      description:
        String((typeof code === "object" ? code.value : code) ?? "Ruff") +
        " · Line " +
        (range.start.line + 1),
      range,
    }));
}
