import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { normalizeText } from "./normalize-text.ts";

const golden = z
  .object({
    version: z.literal(1),
    cases: z.array(z.object({ input: z.string(), expected: z.string(), note: z.string() })),
  })
  .parse(
    JSON.parse(
      readFileSync(new URL("../tests/fixtures/normalize-golden.json", import.meta.url), "utf8"),
    ),
  );

describe("shared search normalisation", () => {
  it.each(golden.cases)("$note: $input", ({ input, expected }) => {
    expect(normalizeText(input)).toBe(expected);
  });

  it("is idempotent, so a normalised index value matches the same normalised query", () => {
    for (const { input } of golden.cases) {
      const once = normalizeText(input);
      expect(normalizeText(once)).toBe(once);
    }
  });

  it("does not use the runtime locale", () => {
    const localeLower = vi.spyOn(String.prototype, "toLocaleLowerCase");
    try {
      expect(normalizeText("TİLİA Tılıa TILIA")).toBe("tilia tilia tilia");
      expect(localeLower).not.toHaveBeenCalled();
    } finally {
      localeLower.mockRestore();
    }
  });
});
