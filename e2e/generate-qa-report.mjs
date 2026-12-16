import fs from "fs";
import path from "path";

const resultsPath = path.resolve("test-results/results.json");
if (!fs.existsSync(resultsPath)) {
  console.error(
    "Missing test-results/results.json — run npx playwright test first.",
  );
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(resultsPath, "utf-8"));
const rows = [];
const failures = [];

function walkSuites(suites) {
  for (const suite of suites || []) {
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        const last = t.results?.[t.results.length - 1];
        const status = last?.status || "unknown";
        const durationSec = ((last?.duration || 0) / 1000).toFixed(2);
        rows.push({
          title: spec.title,
          status: status.toUpperCase(),
          durationSec,
        });
        if (status !== "passed") {
          failures.push({
            title: spec.title,
            error: last?.error?.message || "Unknown failure",
          });
        }
      }
    }
    walkSuites(suite.suites);
  }
}

walkSuites(raw.suites);

const total = rows.length;
const passed = rows.filter((r) => r.status === "PASSED").length;
const failed = total - passed;
const passRate = total ? ((passed / total) * 100).toFixed(1) : "0.0";
const verdict =
  failed === 0
    ? "PASS — Ready for Phase 2 (Load Testing)"
    : "FAIL — Defects Require Fix";

const lines = [
  "# NexusMeet QA Test Report — Phase 1 (E2E, Security & Mobile)",
  "",
  `- **Execution Date:** ${new Date().toLocaleString("en-IN")}`,
  `- **Environment:** Frontend \`http://localhost:5173\` | Backend \`http://localhost:8000\``,
  `- **Browser Engine:** Chromium (Synthetic WebRTC Media + Mobile 390x844 Emulation)`,
  `- **Summary:** **${passed}/${total} Passed (${passRate}%)** | **${failed} Failed**`,
  `- **Release Gate Verdict:** **${verdict}**`,
  "",
  "## Test Case Execution Matrix",
  "",
  "| Test Case | Status | Duration |",
  "| :--- | :--- | :--- |",
  ...rows.map((r) => `| ${r.title} | ${r.status} | ${r.durationSec}s |`),
  "",
  "## Defects & Failure Logs",
  "",
  ...(failures.length === 0
    ? ["No defects detected in Phase 1."]
    : failures.flatMap((f, i) => [
        `### Defect #${i + 1}: ${f.title}`,
        "```text",
        f.error.replace(/\x1B\[[0-9;]*m/g, "").slice(0, 1200),
        "```",
        "",
      ])),
  "## Artifacts",
  "- Interactive HTML Dashboard: `e2e/playwright-report/index.html` (`npx playwright show-report`)",
  "- Raw JSON Results: `e2e/test-results/results.json`",
  "- Failure Traces & Screenshots: `e2e/test-results/`",
];

fs.writeFileSync("QA_REPORT_PHASE1.md", lines.join("\n"), "utf-8");
console.log("Generated e2e/QA_REPORT_PHASE1.md");
