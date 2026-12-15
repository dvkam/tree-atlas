import type { Page } from "@playwright/test";

/** Leaflet ignores zoom input while it animates; wait until the map is still. */
export async function settle(page: Page) {
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const pane = document.querySelector<HTMLElement>(".leaflet-map-pane");
        const proxy = document.querySelector<HTMLElement>(".leaflet-proxy");
        let last = "";
        let stable = 0;
        const tick = () => {
          const now = `${pane?.style.transform}|${proxy?.style.transform}`;
          if (now === last && document.querySelector(".leaflet-zoom-anim") === null) stable++;
          else stable = 0;
          last = now;
          if (stable > 4) resolve(true);
          else requestAnimationFrame(tick);
        };
        tick();
      }),
  );
}

/** Waits until a zoom started by wheel or keys has changed the map scale and finished. */
export async function zoomed(page: Page, before: string) {
  await page.waitForFunction(
    (previous) =>
      document.querySelector<HTMLElement>(".leaflet-proxy")?.style.transform !== previous,
    before,
  );
  await settle(page);
}
export function mapScale(page: Page) {
  return page.evaluate(
    () => document.querySelector<HTMLElement>(".leaflet-proxy")?.style.transform ?? "",
  );
}
