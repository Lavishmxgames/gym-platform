// Fails when the Node.js that runs the job is older than the minimum below.
// Raise MIN_NODE when Node.js publishes a security release for the 24 line.
// Node 24.22.1 (October 2026) fixed an out of bounds write in the Brotli decoder. 24.22.3 (November 10, 2026) fixes high severity HTTP/2 and TLS server flaws. 24.24.0 (December 7, 2026) fixes four more high severity flaws: HTTP/2 use after free, TLS renegotiation with an invalid certificate, bracketed IPv6 that skips the SAN check, and a PEM key that blocks the event loop.
import { pathToFileURL } from "node:url";

export const MIN_NODE = "24.24.0";

const parse = (version) => version.replace(/^v/, "").split(".").map((part) => Number.parseInt(part, 10));

/** True when `version` is at or above `minimum`, comparing major, minor and patch in order. */
export function atLeast(version, minimum) {
  const have = parse(version);
  const need = parse(minimum);
  for (let i = 0; i < 3; i++) {
    const a = have[i] ?? 0;
    const b = need[i] ?? 0;
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    if (a !== b) return a > b;
  }
  return true;
}

/**
 * What to do with a version. `report` is for the Vercel build: it writes the exact version to the build log and never stops the deploy.
 * Vercel picks the patch of Node 24 itself, so a block there could stop every deploy with no way for us to fix it
 */
export function verdict(version, minimum, report) {
  if (atLeast(version, minimum)) return { code: 0, message: null };
  const message = `Node.js ${version} is older than ${minimum}, which has security fixes. Update Node.js.`;
  // The report is a heads up, not an order: on Vercel we do not choose the patch, so it only says what it saw and that the build goes on
  if (report) return { code: 0, message: `WARNING: Node.js ${version} is below the minimum ${minimum} (security fixes). The build continues.` };
  return { code: 1, message };
}

// Only run the check when the file is executed directly, so a test can import `atLeast`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const current = process.versions.node;
  console.log(`Node.js ${current} (minimum ${MIN_NODE})`);
  const { code, message } = verdict(current, MIN_NODE, process.argv.includes("--report"));
  if (message) (code === 0 ? console.warn : console.error)(message);
  if (code !== 0) process.exit(code);
}
