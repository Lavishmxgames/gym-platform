// Ignored Build Step of Vercel (issue 158, docs/environments.md). Exit 0 skips the build, exit 1 builds.
// It skips only when everything since the last successful deployment of the branch is documentation. Any doubt builds.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function isDocument(path) {
  // A file that the web serves or imports is not a document, whatever its extension
  if (/^apps\/[^/]+\/(public|src)\//.test(path)) return false;
  return path.endsWith(".md") || path.startsWith("docs/") || path.startsWith(".claude/");
}

function git(args, cwd) {
  const done = spawnSync("git", args, { cwd, encoding: "utf8" });
  return done.status === 0 ? done.stdout.trim() : null;
}

/** `previous` is VERCEL_GIT_PREVIOUS_SHA: empty on the first deployment of a branch */
export function shouldSkip(previous, cwd = process.cwd()) {
  if (!/^[0-9a-f]{40}$/.test(previous ?? "")) return false;
  // The same commit again is a redeploy by hand, for example after a variable changed
  const head = git(["rev-parse", "HEAD"], cwd);
  if (head === null || head === previous) return false;
  // --no-renames lists both sides, so code moved into docs/ still builds. It fails when the clone is too shallow to hold `previous`
  const changed = git(["diff", "--name-only", "--no-renames", "-z", previous, "HEAD"], cwd);
  if (changed === null) return false;
  const files = changed.split("\0").filter(Boolean);
  return files.length > 0 && files.every(isDocument);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Production is never skipped: after a skipped commit, a redeploy to apply a new variable would be skipped too, and a skip saves no quota
  const skip = process.env.VERCEL_ENV !== "production" && shouldSkip(process.env.VERCEL_GIT_PREVIOUS_SHA);
  console.log(skip ? "only documents changed, skipping the build" : "building");
  process.exit(skip ? 0 : 1);
}
