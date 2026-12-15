import { readFile } from "node:fs/promises";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, expect, it } from "vitest";
import { manifestSchema } from "../src/domain.ts";
import { loadInventory } from "../src/inventory.ts";

const base = "https://suggestion-ranking.test/data/";
const server = setupServer(
  http.get(`${base}*`, async ({ request }) => {
    const path = new URL(request.url).pathname.slice("/data/".length);
    if (!/^releases\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\.(?:json|bin)$/u.test(path))
      return new HttpResponse(null, { status: 400 });
    return new HttpResponse(new Uint8Array(await readFile(`public/data/${path}`)));
  }),
);
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());

it("ranks Edinburgh suggestions by records, not by repeated field references", async () => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile("public/data/manifest.json", "utf8")),
  );
  const edinburgh = manifest.datasets.find((item) => item.id === "edinburgh");
  if (edinburgh === undefined) throw new Error("Edinburgh must be published.");
  const session = await loadInventory(base, edinburgh);
  const texts = session.suggest("ab").map((item) => item.text);
  // 35 records name "Abercorn Crescent, Edinburgh"; "Abercorn Park" has 27 records but 37 references.
  expect(texts.indexOf("Abercorn Crescent, Edinburgh")).toBeLessThan(
    texts.indexOf("Abercorn Park"),
  );
  session.dispose();
});
