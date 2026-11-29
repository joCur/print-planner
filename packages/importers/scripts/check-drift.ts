import { writeFile } from "node:fs/promises";
import { recordedDesign, recordedModels } from "../fixtures/makerworld/index.ts";
import { compareShapes, type ShapeDifference } from "../src/response-shape.ts";

// Compares live design responses with the recorded fixtures. When a shape differs, it writes a
// Markdown report to the path given as the only argument; when nothing differs, it writes
// nothing. A request that fails ends the run with an error, because that is not drift.

const reportPath = process.argv[2];
if (reportPath === undefined) {
  throw new Error("Usage: check-drift.ts <report path>");
}
const apiUrl = process.env.MAKERWORLD_API_URL;
if (apiUrl === undefined || apiUrl === "") {
  throw new Error("MAKERWORLD_API_URL is not set");
}

const requestTimeoutMs = 10_000;

async function fetchLiveDesign(modelId: string): Promise<unknown> {
  const url = new URL(`/v1/design-service/design/${modelId}`, apiUrl);
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(requestTimeoutMs),
  });
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return (await response.json()) as unknown;
}

function describeDifference(difference: ShapeDifference): string {
  switch (difference.change) {
    case "removed":
      return `- \`${difference.path}\` is missing (recorded as ${difference.recorded.join(" or ")})`;
    case "added":
      return `- \`${difference.path}\` is new (${difference.live.join(" or ")})`;
    case "retyped":
      return `- \`${difference.path}\` is ${difference.live.join(" or ")}, recorded as ${difference.recorded.join(" or ")}`;
  }
}

const sections: string[] = [];
for (const [fixture, modelId] of Object.entries(recordedModels)) {
  const differences = compareShapes(recordedDesign(modelId), await fetchLiveDesign(modelId));
  console.log(`Model ${modelId} (${fixture}): ${differences.length} differences`);
  if (differences.length > 0) {
    sections.push(
      [`### Model ${modelId} (${fixture})`, "", ...differences.map(describeDifference)].join("\n"),
    );
  }
}

if (sections.length > 0) {
  const report = [
    "The live MakerWorld design responses no longer match the recorded fixtures in `packages/importers/fixtures/makerworld`.",
    "",
    "Check whether the importer mapping still holds, then record the fixtures again.",
    "",
    ...sections.flatMap((section) => [section, ""]),
  ].join("\n");
  await writeFile(reportPath, report);
  console.log(`Drift found, report written to ${reportPath}`);
}
