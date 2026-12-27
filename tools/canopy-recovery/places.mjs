// Reconstruction of the observed row shape. Supply decoded rows from a trusted source.
// The caller still verifies the release files, content hashes, and publisher evidence.
function box(bounds) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite))
    throw new Error("Invalid bounds");
  const [w, s, e, n] = bounds;
  if (!(w >= -180 && e <= 180 && s >= -90 && n <= 90 && w < e && s < n))
    throw new Error("Invalid extent");
  return [...bounds];
}

export function readPlaces(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error("Empty directory");
  const byId = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 9) throw new Error("Unexpected row");
    const [id, city, country, count, release, sha256, bounds, viewBounds, aliases] = row;
    if (![id, city, country, release, sha256].every((v) => typeof v === "string" && v.trim())
        || !/^[a-zA-Z0-9-]+$/u.test(id) || !/^[a-zA-Z0-9-]+$/u.test(release)
        || !/^[a-f0-9]{64}$/u.test(sha256) || byId.has(id)
        || !Number.isSafeInteger(count) || count < 1
        || !Array.isArray(aliases) || !aliases.every((a) => typeof a === "string" && a.trim()))
      throw new Error("Invalid or repeated inventory");
    byId.set(id, {
      id, city, country, count, release, sha256, bounds: box(bounds),
      ...(viewBounds === null ? {} : { viewBounds: box(viewBounds) }),
      aliases: [...new Set(aliases)],
    });
  }
  return byId;
}

// This checks the routing and release join only. Validate the entire descriptor separately.
export function matchRelease(byId, id, requestedRelease, descriptor) {
  const active = byId.get(id);
  if (!active) throw new Error("Missing catalogue entry");
  const expected = requestedRelease ?? active.release;
  if (descriptor.dataset !== id || descriptor.release !== expected)
    throw new Error("Saved link and returned release disagree");
  return { active, archived: expected !== active.release };
}
