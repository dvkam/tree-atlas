# Map and street-level imagery evaluation

- Date: 20 December 2026
- Status: decision record for scoping; no production migration is approved by this document
- Question: can Tree Atlas use a more elegant map, such as Google Maps, combined with Street View or street-level tree photos where available?

## Decision summary

Yes, inline street-level imagery is technically possible, but **do not replace the v1 basemap with Google Maps Platform**. The cost, key management, privacy flow-down, no-caching rules, and restrictions on mixing Google content with non-Google maps are a poor fit for the current static, zero-telemetry atlas.

Keep the v1 map on the existing Leaflet implementation. Treat the basemap upgrade and tree photography as separate tracks:

1. **Basemap:** prototype MapLibre GL JS vector tiles after v1, using OpenFreeMap or self-hosted Protomaps PMTiles on object storage/custom infrastructure. Measure it on the same phone and network gates as the current map before adoption.
2. **Tree photography:** add provider-neutral nearby street imagery progressively. The safest first step is an outbound Google Street View deep link. Open imagery (Panoramax, KartaView, and potentially Mapillary) is complementary but measured coverage is too low to be the only provider. Inline Google imagery is possible through the unlimited-free Embed API or metered Static/Dynamic APIs, but only after deciding billing jurisdiction, privacy policy, attribution, and machine-driveability requirements.

Street imagery should not block the v1 release defined in [release criteria](release-criteria.md). None of the v1 gates requires photographs, and the current product already labels records and provenance without implying that a panorama is a photograph of the exact tree.

## Current implementation and constraints

The production map is isolated behind `src/map-region.tsx` and implemented in `src/map.tsx`:

- Leaflet 1.9.4, raster OpenStreetMap tiles, optional Copernicus WMS canopy overlay, Supercluster grouping, canvas tree dots, custom nearest-dot hit testing, keyboard-focusable cluster badges, and a selection pane.
- The map is lazy-loaded behind an error boundary, so search and record browsing still work when map code or tiles fail.
- The checked-in assets are static files on GitHub Pages. `docs/operations.md` records a 995 MB public-asset budget and candidate use of 966.8 MB, leaving 28.2 MB.
- The public site currently has no application API key, billing account, analytics, or application accounts. [README](../README.md) explicitly warns that direct OpenStreetMap tiles are best-effort and that a provider must be chosen before wider deployment.
- [ADR 0002](adr/0002-rust-postgresql-backend.md) keeps the public site, Pages deployment, browser engine, offline use, and saved links static for now. The Rust + PostgreSQL service is an evaluation track with a planning ceiling of €30/month; the frontend does not call it yet.

This means a basemap decision is not only visual. It affects privacy, legal notices, test isolation, offline/cache behavior, accessibility, deployment budget, and the requirement that user interactions remain machine-driveable.

## Measurements

### JavaScript and tile bytes

A production build of current `main` produced a lazy map chunk of **159.27 kB raw / 47.78 kB gzip**. A minimal Vite bundle importing only `maplibre-gl` and `pmtiles` produced **1,241.69 kB raw / 296.10 kB gzip**. That is **248.32 kB more compressed JavaScript**, about **0.5 s** of additional transfer at the 500,000 bytes/s response rate used by the documented phone-network performance test, before MapLibre CSS, glyphs, sprites, or style JSON are counted.

At Vienna centre (48.208174, 16.373819; z11 tile 1117/710 and z15 tile 17874/11362), compressed Protomaps vector tiles were also larger than the corresponding OpenStreetMap raster PNGs in this spot check:

| Zoom | Protomaps vector tile | OpenStreetMap raster tile |
| ---: | --------------------: | ------------------------: |
|   11 |         104,881 bytes |              40,046 bytes |
|   15 |         125,577 bytes |              40,799 bytes |

Vector tiles are sharper, styleable, and can overzoom, but they are not inherently lighter on first load. The map is lazy and the rest of the atlas remains usable without it, so the bundle cost is contained; it still needs physical-device measurement before adoption. No in-app MapLibre prototype was built for this evaluation, so rendering frame rate, memory, interaction latency, and visual fit remain unmeasured rather than being inferred from library claims.

### PMTiles hosting footprint

Using the 19 December 2026 Protomaps planet build, city extracts bounded around inventory extents had these sizes. The archives contain gzip-compressed MVT tiles at z0-z15; z16-z19 map views would overzoom z15 data:

| City extract |     Size |
| ------------ | -------: |
| Porto        |   6.9 MB |
| Geneva       |  27.8 MB |
| Vienna       |  36.9 MB |
| Paris        |  47.1 MB |
| Berlin       |  79.5 MB |
| London       | 125.8 MB |

The six listed extracts total **324.0 MB**. Even Vienna + Porto is **43.8 MB**, more than the 28.2 MB left in the Pages asset budget. GitHub Pages did return HTTP 206 partial content for a range request in the probe, so PMTiles range reads technically work there, but the budget makes hosting city basemap archives in the current static release impractical. External object storage or a tile service is required.

Cloudflare R2 is representative of that object-storage path: as of this evaluation, standard storage includes 10 GB-month, 1 million Class A operations, and 10 million Class B operations per month free, with no Internet egress charge; beyond that, Class B reads cost $0.36/million. [Cloudflare’s pricing schedule](https://developers.cloudflare.com/r2/pricing/) lists $0.015/GB-month for Standard storage on the evaluation date. The $0.0185 rate starts on 1 January 2027 for new subscriptions and 15 March 2027 for continuing subscriptions. That makes self-hosted PMTiles plausibly **$0-5/month** at moderate traffic, but this is an infrastructure assumption to verify, not a measured production bill.

OpenFreeMap is the zero-infrastructure alternative: its public instance states that it is free, keyless, cookieless, and unlimited for map views, but also free of an SLA and dependent on donations/sponsorship. Its terms expressly allow limited user-initiated offline downloads (at most 3,000 tiles and 50 MB per download, with concurrency limits). That is much closer to Tree Atlas's architecture than Google terms, but availability risk must be accepted or mitigated by self-hosting.

### Crowdsourced street-level imagery coverage

Coverage was measured against 216 deterministic pseudo-random sampled records: five per inventory where available, unweighted across inventories, using each record's coordinates. Panoramax was queried with `place_distance=3-30` and `place_fov_tolerance=60`; KartaView with a 30 m radius. A hit only means that at least one image exists nearby; it does **not** prove that the exact tree is visible, unobstructed, current, or correctly framed. The union counts nearby hits for these two services in this sample. It cannot estimate Google coverage or prove visibility.

| Country        |            Panoramax |            KartaView |       Either service | Samples |
| -------------- | -------------------: | -------------------: | -------------------: | ------: |
| France         |                   20 |                    8 |             22 (55%) |      40 |
| Germany        |                    5 |                    8 |             11 (37%) |      30 |
| Portugal       |                    0 |                    5 |              5 (33%) |      15 |
| Switzerland    |                    2 |                    6 |              6 (30%) |      20 |
| Netherlands    |                    7 |                    3 |              8 (27%) |      30 |
| Austria        |                    0 |                    1 |              1 (20%) |       5 |
| Spain          |                    0 |                    3 |              3 (20%) |      15 |
| Belgium        |                    3 |                    1 |              4 (20%) |      20 |
| United Kingdom |                    0 |                    3 |              3 (15%) |      20 |
| Italy          |                    0 |                    1 |               1 (5%) |      20 |
| Luxembourg     |                    0 |                    0 |               0 (0%) |       1 |
| **Total**      | **37 / 216 (17.1%)** | **39 / 216 (18.1%)** | **64 / 216 (29.6%)** | **216** |

If these stratified samples are treated as independent draws, the 95% Wilson interval for the unweighted 29.6% union estimate is about 23.9%-36.0%; treat it as indicative rather than a strict all-record confidence interval. France is useful because Panoramax coverage is strongest there, but the all-atlas result is too low for crowdsourced imagery alone to satisfy “photos where available” in a consistent product.

Both APIs allowed browser cross-origin reads from the production Pages origin in the probe. Indicative server-to-API latency from the evaluation VM was about 450 ms median for Panoramax search and about 660 ms median for KartaView after an initial cold request; these are not browser performance gates.

Mapillary was not included in the coverage measurement because even unauthenticated metadata search requires a registered application access token. Its public API documentation describes a free tier intended for non-commercial use with up to 250,000 monthly image metadata calls and 50,000 image-view requests, CC-BY-SA 4.0 imagery, attribution requirements, and a registered-client requirement. Coverage should be measured before treating it as a provider.

An offline/self-hosted open-imagery pipeline is legally more feasible than copying Google imagery, but not yet operationally justified: nearby-image coverage is sparse, images are much larger than tree index records, every copied asset needs license/attribution/capture-date provenance and update handling, and proximity still does not establish that the exact tree is visible. Build the provider-neutral online lookup first; consider selective caching only after product validation and a storage estimate.

## Google Maps Platform options

Prices below are the official global list prices checked on 20 December 2026. They can change and do not include taxes or negotiated pricing.

| Google option                     |                                    Free allowance |          List price beyond allowance | Fit                                                                       |
| --------------------------------- | ------------------------------------------------: | -----------------------------------: | ------------------------------------------------------------------------- |
| Dynamic Maps JavaScript map       |                            10,000 map loads/month | $7 per 1,000 loads (first paid tier) | Polished but metered basemap                                              |
| Built-in Pegman in Dynamic Maps   | no separate charge in the Street View usage guide | programmatic panorama use is metered | Good manual UX if the implementation stays inside the built-in control    |
| Programmatic `StreetViewPanorama` |                        5,000 instantiations/month |      $14 per 1,000 (first paid tier) | Best embedded UX; expensive if opened routinely                           |
| Street View Static image          |                               10,000 images/month |       $7 per 1,000 (first paid tier) | Predictable thumbnail; non-interactive and still metered                  |
| Street View Metadata lookup       |                       unlimited, no listed charge |                                   $0 | Correct availability/position/date lookup, but requires an API key        |
| Maps Embed API Street View iframe |                                         unlimited |                                   $0 | Cheapest embedded interactive panorama, with important restrictions below |
| Maps URLs outbound panorama link  |                                         unlimited |                       $0, no API key | Cheapest and simplest integration, but leaves Tree Atlas                  |

Google's Street View usage guide says the built-in Pegman experience and `StreetViewService` are not billed, while the SKU page lists `google.maps.StreetViewPanorama()` and `Map.getStreetView()` as Dynamic Street View triggers. Treat user-operated built-in Pegman as the no-extra-charge path and any programmatic panorama access as billable; because the documents are easy to misread, validate the boundary in Cloud billing before depending on it.

Illustrative monthly cost, assuming one Dynamic Map load per session, shows why the basemap itself is the problem:

| Architecture                                              | 5,000 sessions |                       25,000 sessions |                      100,000 sessions |
| --------------------------------------------------------- | -------------: | ------------------------------------: | ------------------------------------: |
| Current Leaflet + OSM raster                              |             $0 | $0, but OSMF policy/availability risk | $0, but OSMF policy/availability risk |
| Google Dynamic Map, Pegman only                           |             $0 |                            about $105 |                            about $630 |
| Google Dynamic Map + one Static Street View photo/session |             $0 |                            about $210 |                          about $1,260 |
| Google Dynamic Map + two programmatic panoramas/session   |      about $70 |                            about $735 |                          about $3,100 |
| MapLibre + OpenFreeMap/R2 + outbound/open imagery         |     about $0-5 |                            about $0-5 |                           about $0-15 |

### Google constraints that matter to Tree Atlas

1. **Caching and scraping:** the global terms prohibit scraping, bulk downloading, caching, storing, resharing, or rehosting Google Maps content except as specifically permitted. Street View images cannot be bundled into immutable releases or prefetched into an offline cache. The same terms explicitly use constructing an index of tree locations from Street View imagery as a prohibited example of creating content from Google Maps content. Tree Atlas does not derive its inventory from Street View, but automated extraction/alignment from imagery must not be added.
2. **Mixing with a non-Google map:** the global terms say not to display Street View imagery and non-Google maps on the same screen. The EEA terms effective July 2025 are different: customers may use third-party mapping products at their own discretion, provided Google and non-Google content are clearly distinguished. Whether this exception applies depends on the billing address; it is a legal/account decision, not something this evaluation can infer.
3. **Privacy and terms flow-down:** applications using Google Maps content must present applicable Google end-user terms and privacy policy. End-user requests go to Google, changing the current zero-application-telemetry posture and adding cookie/consent analysis in Europe.
4. **API keys and abuse controls:** even free Embed and Metadata usage requires an API key and normally a Cloud project. A static browser bundle cannot hold a URL-signing secret. Static Street View signed URLs therefore belong behind the Rust service if signing is used; unsigned browser usage needs strict referrer and quota limits. Because caching is prohibited, a signed/proxied static thumbnail must be treated as a fresh billable request on each view rather than CDN-cacheable content.
5. **Embed API limitations:** the Embed API is free with unlimited requests, requires a key, supports a `streetview` mode with `location`, `heading`, `pitch`, and `fov`, and has no daily or usage rate limit. However, embedded maps must be at least 200×200 px, may display advertisements, run in an opaque cross-origin iframe, and cannot expose the same machine-readable state/events as a first-party component.
6. **Availability and framing:** Street View coverage is road-centric. Parks, cemeteries, courtyards, pedestrian zones, and rows behind buildings may have no useful imagery. Metadata can snap up to roughly 50 m away; capture dates can differ by years from inventory observations, winter images can be leafless, and Google does not offer a switch to exclude user-contributed photospheres. When `heading` is omitted, Google says it chooses/calculates a heading toward the requested location, but exact framing is still not guaranteed because of snapping, inventory coordinate precision, occlusion, and tree height. A controlled implementation should verify the camera position, compute or override `heading`, and label capture date and distance rather than calling the result a verified photo of the tree.

## Option comparison

| Option                                                | Visual/product quality                                 | Cost/operations                                                     | Terms/privacy fit                                                                            | Verdict                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Keep Leaflet + direct OSM raster for v1               | Familiar but raster/non-premium                        | $0; no key; existing tests/accessibility                            | Strong privacy fit, but OSM tiles are best-effort and not intended for heavy production use  | **Keep for v1**                                                         |
| Google Dynamic Maps + built-in Pegman                 | Excellent base map and manual Street View UX           | Costs scale with map loads; key/billing required                    | Poor fit for no-caching and privacy posture; no same-screen problem because it is all Google | **Do not adopt under current budget**                                   |
| Google Dynamic Maps + embedded panorama/static photo  | Excellent when imagery exists                          | Costs scale quickly at meaningful traffic                           | Same issues; programmatic panorama is expensive                                              | **Not default; possible only with a separate budget**                   |
| Maps Embed Street View iframe in current Leaflet UI   | Interactive Google imagery without Dynamic Map charges | Unlimited free but key/billing project; opaque iframe; possible ads | Conditional: global same-screen restriction unless EEA terms apply; privacy/terms flow-down  | **Best low-cost inline Google candidate, after legal/privacy decision** |
| Outbound Google Maps URL panorama                     | Uses full Google UX outside the app                    | Free, unlimited, no key                                             | Lowest integration risk; no embedded same-screen mixing and no Google script in Tree Atlas   | **Best first step**                                                     |
| MapLibre GL + OpenFreeMap                             | Vector, styleable, polished; no API key                | $0 public service, no SLA                                           | Good privacy/control; OSM attribution still required                                         | **Best near-term vector prototype**                                     |
| MapLibre GL + self-hosted PMTiles on R2/custom domain | Vector, styleable, controlled                          | Likely $0-5/month at moderate traffic; infrastructure to operate    | Strongest control and offline/self-hosting path                                              | **Best durable post-v1 direction**                                      |
| Panoramax/KartaView/Mapillary inline or links         | Real street-level photos, open licensing               | Free/public APIs, but reliability and coverage vary                 | Open licenses/attribution; no broad coverage guarantee                                       | **Complement, not sole solution**                                       |

## Recommended path

1. **Do not make map photography or a basemap migration a v1 blocker.** v1's documented gates concern correctness, failure isolation, accessibility, performance, release integrity, and provenance.
2. **Add imagery progressively and explicitly.** The first low-risk increment can be a machine-driveable “Open nearby street imagery” action in record details that opens a Google Maps URL panorama in a new tab. Label it as nearby street imagery, not as a verified photo of the exact tree. Because a Maps URL is only a navigation link, Tree Atlas cannot know before the click whether Google will find a panorama unless it also uses the keyed Metadata API. Where Panoramax, KartaView, or later Mapillary returns nearby imagery, offer those provider links/views as open alternatives.
3. **Prototype inline Google Embed only behind a decision flag.** If the billing account is in the EEA and the privacy/terms requirements are accepted, compare the unlimited Embed iframe against the outbound link. Do not use programmatic `StreetViewPanorama` as the default; reserve it for a funded premium UX.
4. **Prototype MapLibre separately from photography.** Use OpenFreeMap for the first visual prototype and PMTiles/R2 for the durable architecture. Reimplement cluster semantics deliberately: the backend already uses screen-grid clustering while the browser uses Supercluster, and ADR 0002 leaves that presentation mismatch open. Recreate the Copernicus overlay, custom hit testing, 44×44 px targets, failure boundary, URL state, and all map browser tests rather than relying only on library defaults.
5. **Measure before replacing.** A migration candidate must run the documented Vienna/Geneva/Porto/London phone-network measurements and physical-device gate. Required metrics: first usable map, memory, tile bytes per typical session, interaction frame rate with 1,000 visible markers/clusters, failure behavior without tiles, accessibility contrast/targets, and machine-driveable controls.
6. **If inline Static Street View is later desired, put it behind the Rust service.** Use Metadata first, compute camera-to-tree heading, cache only IDs/data the terms permit, sign or proxy image requests as appropriate, enforce quota caps, display capture date/distance/copyright, and never prefetch imagery for whole inventories.
7. **Expose the imagery action as data, not only as a click.** Whether implemented in the browser or the Rust service, the machine-driveable operation should be equivalent to `streetImagery(recordId, provider?)` and return structured states such as `unchecked`, `available`, `unavailable`, `not-checkable-offline`, `provider-error`, `viewerUrl`, `embedUrl`, `captureDate`, `distanceMeters`, `license`, and `attribution`. An outbound URL starts in an explicit `unchecked` state. Return a URL only for a record with coordinates, and contact the provider only after the visitor chooses the link. A URL alone cannot establish availability.

## Open decisions

1. Is any Google Cloud billing account registered with an EEA billing address, making the EEA third-party-map terms applicable?
2. Is it acceptable to add Google end-user terms, privacy-policy linkage, and Google network requests/cookies to a currently zero-telemetry static site?
3. Is an outbound Street View link enough for the first version of tree photos, or is inline imagery a hard product requirement?
4. Should the vector basemap use OpenFreeMap's free no-SLA service, paid/supporting infrastructure, or self-hosted PMTiles on R2/custom infrastructure?
5. Must Mapillary coverage be measured before the provider-neutral photo UI is designed? Recommended: yes.

## Sources

- [OpenStreetMap Foundation tile usage policy](https://operations.osmfoundation.org/policies/tiles/)
- [Google Maps Platform pricing](https://developers.google.com/maps/billing-and-pricing/pricing) and [SKU details](https://developers.google.com/maps/billing-and-pricing/sku-details/maps)
- [Google Maps JavaScript Street View documentation](https://developers.google.com/maps/documentation/javascript/streetview)
- [Street View Static requests](https://developers.google.com/maps/documentation/streetview/request-streetview), [metadata](https://developers.google.com/maps/documentation/streetview/metadata), [usage and billing](https://developers.google.com/maps/documentation/streetview/usage-and-billing), and [digital signatures](https://developers.google.com/maps/documentation/streetview/digital-signature)
- [Maps Embed API guide](https://developers.google.com/maps/documentation/embed/embedding-map) and [usage and billing](https://developers.google.com/maps/documentation/embed/usage-and-billing)
- [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)
- [Google Maps Platform global terms](https://cloud.google.com/maps-platform/terms), [EEA terms](https://cloud.google.com/terms/maps-platform/eea), and [EEA service-specific terms](https://cloud.google.com/terms/maps-platform/eea/maps-service-terms)
- [OpenFreeMap](https://openfreemap.org/) and [terms](https://openfreemap.org/tos/)
- [MapLibre GL JS](https://maplibre.org/) and [Protomaps basemap downloads](https://docs.protomaps.com/basemaps/downloads)
- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Panoramax API](https://api.panoramax.xyz/api) and [federated catalogue/license documentation](https://docs.panoramax.fr/federated-catalog/)
- [Mapillary API documentation](https://www.mapillary.com/developer/api-documentation/)
- [KartaView API documentation](https://kartaview.org/docs)
