import snapshot from "../../scripts/pages-v1.json" with { type: "json" };
import { savedRecordJourney } from "../archive-journey.ts";

// Both static builds publish the same versioned subset of the full API archive.
for (const release of snapshot.archives) savedRecordJourney(release);
