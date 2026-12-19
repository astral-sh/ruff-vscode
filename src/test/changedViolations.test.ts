import * as assert from "assert";
import type { Diagnostic } from "vscode";
import { changedViolations } from "../common/changedViolations";

suite("Changed Ruff diagnostics", () => {
  test("keeps Ruff rule codes on edited lines and ignores other sources and context", () => {
    const diagnostic = (source: string, line: number) =>
      ({
        source,
        range: { start: { line } },
        code: { value: "F401" },
        message: "unused",
      }) as unknown as Diagnostic;
    const items = changedViolations("@@ -1,2 +1,2 @@\n-old\n+new\n context", [
      diagnostic("Ruff", 0),
      diagnostic("Ruff", 1),
      diagnostic("Pylance", 0),
    ]);
    assert.strictEqual(items.length, 1);
    assert.match(items[0].description, /F401.*Line 1/);
    assert.deepStrictEqual(changedViolations("@@ -1 +0,0 @@\n-old", [diagnostic("Ruff", 0)]), []);
  });
});
