import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { acquisition, catalogue, changeReport, requireComplete } from "./refresh-report.ts";

const run = promisify(execFile);
const publication = resolve("public/data");
const raw = resolve("data/raw");
const reportText = (report: Awaited<ReturnType<typeof changeReport>>) =>
  JSON.stringify(report, null, 2) + "\n";

async function stage() {
  const active = await catalogue(publication);
  const input = acquisition(await readFile(resolve(raw, "provenance.json")));
  requireComplete(active, input);

  await mkdir(".tmp", { recursive: true });
  if (!(await lstat(".tmp")).isDirectory())
    throw new Error("Staging requires a local .tmp directory.");
  const workspace = await mkdtemp(resolve(".tmp/refresh-"));
  try {
    // The existing preparation job writes relative to cwd. Give it an independent copy including
    // archives, so immutable collisions and the Pages budget are checked against the real history.
    await cp("public", resolve(workspace, "public"), {
      recursive: true,
      mode: constants.COPYFILE_FICLONE,
      filter: async (path) => {
        if ((await lstat(path)).isSymbolicLink())
          throw new Error("Unexpected link under public: " + path);
        return true;
      },
    });
    const options = { cwd: workspace };
    await run(
      process.execPath,
      [
        "--max-old-space-size=8192",
        resolve(import.meta.dirname, "prepare.ts"),
        "--reuse-unchanged",
        "--raw-root",
        raw,
      ],
      options,
    );
    const candidate = await catalogue(resolve(workspace, "public/data"));
    if (candidate.evidence.provenance !== input.provenance)
      throw new Error("Acquisition changed during staging.");
    await run(
      process.execPath,
      [resolve(import.meta.dirname, "quality-cards.ts"), "--check"],
      options,
    );
    const report = await changeReport(active, candidate);
    if ((await catalogue(publication)).sha256 !== active.sha256)
      throw new Error("The active manifest changed during staging.");
    await writeFile(resolve(workspace, "changes.json"), reportText(report), { flag: "wx" });
    return { path: relative(process.cwd(), workspace), budget: report.budget };
  } catch (error) {
    // Only the fresh workspace from this invocation can be discarded.
    await rm(workspace, { recursive: true, force: true });
    throw error;
  }
}

function checkBudget({ exceeded, bytes }: Awaited<ReturnType<typeof changeReport>>["budget"]) {
  if (exceeded && values.target === "api") {
    console.error(
      `Candidate needs ${bytes} bytes and exceeds the GitHub Pages budget. Stage only on the API host with a separate release archive.`,
    );
    return;
  }
  if (exceeded) {
    console.error(
      `Candidate needs ${bytes} bytes and exceeds the GitHub Pages budget. Retain the report for review and do not publish this candidate.`,
    );
    process.exitCode = 1;
  }
}

const { values } = parseArgs({
  options: {
    target: { type: "string", default: "pages" },
    stage: { type: "boolean" },
    compare: { type: "string" },
    baseline: { type: "string" },
  },
});
if (values.target !== "pages" && values.target !== "api")
  throw new Error("Use --target pages or --target api.");
if (values.stage && values.compare === undefined && values.baseline === undefined) {
  const result = await stage();
  console.log(result.path);
  checkBudget(result.budget);
} else if (values.compare && !values.stage) {
  const current = await catalogue(publication, values.baseline);
  const candidate = await catalogue(resolve(values.compare, "public/data"));
  const report = await changeReport(current, candidate);
  process.stdout.write(reportText(report));
  checkBudget(report.budget);
} else
  throw new Error("Use --stage or --compare <candidate workspace> [--baseline <prior manifest>].");
