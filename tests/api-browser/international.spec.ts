import { expect, test } from "@playwright/test";

// These landmarks are publisher IDs and positions, independent of the atlas manifest.
// CI imports a small API subset and serves other cities via the pinned static fallback.
// With the full database loaded, ATLAS_WORLD=1 also requires a successful API detail.
for (const [city, id, label, position] of [
  ["austin", "row-7zry-drhj-82cw", "Inventory record", [-97.7401419996486, 30.186985000248303]],
  ["montreal", "H-6", "Févier Skyline / Skyline Honey-Locust", [-73.715515, 45.535151]],
  ["calgary", "T-11111", "LINDEN, GREEN SPIRE", [-114.0744431, 50.8774538]],
  ["ahmedabad", "102858", "Red silk cotton", [72.56197, 23.0456]],
  ["washingtondc", "118497625", "Sugar maple", [-77.03891410630281, 38.92876221218896]],
  ["melbourne", "1013381", "Dutch Elm", [144.9506598, -37.81223294]],
  ["chattogramosm", "4384891046", "Unidentified tree", [91.8435205, 22.3370786]],
  ["xianyangosm", "14014898343", "Unidentified tree", [108.7384869, 34.3729051]],
  ["detroitosm", "2384233896", "Unidentified tree", [-83.0509558, 42.3322876]],
  ["suwonosm", "10934073137", "느티나무", [127.0146904, 37.2819408]],
  ["adelaideosm", "13273333074", "Hesperocyparis macrocarpa", [138.5970274, -34.9370914]],
  ["seoul", "01-00004", "벚나무류", [126.9659692, 37.56758229]],
  ["seoul", "14-00268", "양버즘나무", null],
  ["taipei", "768", "榕", [121.5056, 25.0232]],
  ["taipei", "4717", "榕", null],
  ["taoyuan", "八德區001", "茄苳", [121.284395, 24.929332]],
  ["hachioji", "028385", "ケヤキ", [139.4235161, 35.63951133]],
  ["machida", "000264", "ケヤキ", [139.4835, 35.58461644]],
  ["hyderabad", "WWFIN:HATS:202401:P001", "Peltophorum pterocarpum", [78.40973623, 17.41847396]],
  ["bengaluru", "6898", "Jackfruit", [77.60029, 12.89693]],
  ["chennai", "12460", "Indian laburnum", [80.26106, 12.99641]],
  ["mumbai", "30604", "Country Fig", [72.82001, 19.12891]],
  ["pune", "12705", "Indian Cork Tree", [73.83621, 18.53086]],
  ["beijing", "10031110260", "九龙柏", [116.4064333, 39.8773023]],
  ["guangzhou", "13866448977", "木棉王", [113.2599419, 23.1367074]],
  ["bratislava", "1", "Inventory record", [17.043638180150634, 48.18030703065645]],
  ["southdublin", "1", "Acer pseudoplatanus", [-6.427226701486915, 53.31416449569767]],
  ["prague", "53469", "dub letní", [14.350659010824158, 50.064582759373515]],
  ["reykjavik", "166128", "Þingvíðir", [-21.85321457637174, 64.12697993357166]],
  ["namur", "11442", "Charme", [4.8712471601, 50.4575674238]],
  ["neuss", "172833:2", "Eibe", [6.694867014884939, 51.19234537064438]],
  ["neuss", "396751", "Gleditschie", null],
  ["dortmund", "00008100:000a0000", "BUCHE", [7.603687360233009, 51.53386185714599]],
  ["linz", "row-1", "Weiß-Birke", [14.2592497676175, 48.31945538154956]],
  ["grenoble", "34835", "Prunus serrulata", [5.740131798404362, 45.167098421885385]],
  [
    "vejle",
    "1",
    "Platanus (platan) · Platan, Platanus acerifolia",
    [9.535678278073753, 55.7144217327355],
  ],
  ["mulhouse", "18212", "ACER PLAT. OLMSTED", [7.288673124931862, 47.72685366045053]],
  ["dunlaoghaire", "607", "Cypress spp", [-6.2319886205072885, 53.270435657972854]],

  ["buenosaires", "26779", "Tipuana tipu", [-58.3785628928503, -34.5949023233017]],
  ["bucaramanga", "1", "Oití", [-73.126546448, 7.145526138]],
  ["rosario", "1", "JACARANDA", [-60.628573971256, -32.9497472430855]],
  ["sanjosedemayo", "21", "Fresno americano hembra", [-56.7156361793052, -34.3435468201185]],
  ["bogota", "02010202000106", "Palma de cera", [-74.06484393199997, 4.641955584847641]],
  ["ladorada", "1", "Tatamaco", [-74.67314400014436, 5.485320000093969]],
  ["pereira", "1", "Acacia amarilla", [-75.689739607, 4.81597588]],
  ["pereira", "45124", "Guayacan rosado", null],
  ["cambridge", "10", "Red maple", [-71.11938282352526, 42.383648091587126]],
  ["sanfrancisco", "1", "Monterey Pine", [-122.468983, 37.78661]],
  ["vancouver", "9047", "KWANZAN FLOWERING CHERRY", [-123.09307599981736, 49.26169399873041]],
  ["buenosaires", "28091", "Jacaranda mimosifolia", null],
] as const) {
  test(`${city} opens publisher record ${id} on a phone`, async ({ page }) => {
    await page.route("https://**", (route) => route.abort());
    let apiDetail = false;
    page.on("response", (response) => {
      if (response.url().endsWith("/api/v1/detail") && response.ok()) apiDetail = true;
    });
    await page.goto(`/?city=${city}&tree=${city}%3A${id}`);
    const details = page.getByRole("region", { name: "Selected tree details" });
    await expect(details.getByRole("heading")).toHaveText(label, { timeout: 30000 });
    await expect(details).toContainText("Source ID " + id);
    const tree = await page.evaluate(() => window.treeAtlas?.getState().detail.tree);
    expect(tree).toMatchObject({ dataset: city, sourceId: id, position });
    if (position === null) await expect(details).toContainText("Location not mapped");
    if (city === "taipei" && id === "4717") {
      await expect(details).toContainText("the marker is withheld");
      await expect(page.locator(".source-footer")).toContainText(
        "1 record with no mapped position",
      );
    }
    if (city === "austin") await expect(details).toContainText("Vacant Site");
    if (city.endsWith("osm")) {
      expect(tree).toMatchObject({ observedAt: null });
      await expect(page.getByRole("link", { name: "Community database (JSON)" })).toHaveAttribute(
        "href",
        /community\.json$/u,
      );
      await expect(page.locator(".source-footer")).toContainText("OpenStreetMap contributors");
    }
    if (city === "seoul") {
      await expect(page.locator(".source-footer")).toContainText("서울특별시 공공데이터");
    }
    if (process.env["ATLAS_WORLD"] === "1") {
      expect(apiDetail).toBe(true);
      await expect(page.locator(".source-fallback")).toHaveCount(0);
    }
  });
}
