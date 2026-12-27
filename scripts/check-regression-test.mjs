// A security fix ships with a regression test, see docs/vulnerability-triage.md.
// Applies to a pull request labeled `type: security`, or titled `fix(security)`, that changes application code.
// The way out is a line in the body that says why, "Sin prueba de regresión: ..." or "No regression test: ...".
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const TEST_FILE = /\.(test|spec)\.(ts|tsx|mjs|js)$/;
const CODE_FILE = [/^(apps|packages)\/[^/]+\/(src|scripts|drizzle)\/.+\.(ts|tsx|mjs|js|sql)$/, /^apps\/web\/[^/]+\.(ts|mjs|js)$/, /^scripts\/.+\.(mjs|sh)$/];
const REASON = /^[ \t]*(?:\*[ \t]*)?(?:sin prueba de regresión|no regression test)[ \t]*:[ \t]*\S.{9,}$/im;

export function checkRegressionTest({ title = "", labels = "", body = "", changed, exists }) {
  const security = labels.split(",").includes("type: security") || /^fix\(security\)/.test(title);
  if (!security) return null;
  if (!changed.some((file) => !TEST_FILE.test(file) && CODE_FILE.some((pattern) => pattern.test(file)))) return null;
  if (changed.some((file) => TEST_FILE.test(file) && exists(file))) return null;
  if (REASON.test(body)) return null;
  return 'A security change to code needs a regression test in the same pull request. If it cannot be tested, say why in the body: "Sin prueba de regresión: ..." and "No regression test: ...".';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { BASE_SHA, HEAD_SHA, PR_TITLE, LABELS, PR_BODY } = process.env;
  // Without renames a moved file shows as removed and added, so both paths are seen
  const changed = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", `${BASE_SHA}...${HEAD_SHA}`], { encoding: "utf8" }).split("\0").filter(Boolean);
  const error = checkRegressionTest({ title: PR_TITLE, labels: LABELS, body: PR_BODY, changed, exists: existsSync });
  if (error) {
    console.error(error);
    process.exit(1);
  }
}
