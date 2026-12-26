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

// Only run the check when the file is executed directly, so a test can import `atLeast`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const current = process.versions.node;
  console.log(`Node.js ${current} (minimum ${MIN_NODE})`);
  if (!atLeast(current, MIN_NODE)) {
    console.error(`Node.js ${current} is older than ${MIN_NODE}, which has security fixes. Update Node.js.`);
    process.exit(1);
  }
}
