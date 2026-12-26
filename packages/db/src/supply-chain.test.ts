import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Guard for docs/supply-chain-and-installers.md: no script, hook, workflow or setup doc may download and run code without a check.
// Docs and comments are scanned too, so a doc cannot show a bad example, not even inside a code fence.
// It reads text only. It cannot see what is installed on a machine, that is an owner check.
// Shapes that fail: a download piped into a shell or an interpreter, npx or dlx of a package without an exact version, an action not pinned to a full SHA.

const root = join(import.meta.dirname, "..", "..", "..");

function walk(dir: string, accept: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === ".next") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, accept));
    else if (accept(name)) out.push(path);
  }
  return out;
}

const notTest = (name: string) => !/\.test\.[cm]?[jt]s$/.test(name);
const packageDirs = ["apps", "packages"].flatMap((group) => readdirSync(join(root, group)).map((name) => join(root, group, name)));

const targets = [
  ...walk(join(root, "scripts"), (n) => /\.(mjs|js|sh)$/.test(n) && notTest(n)),
  ...packageDirs.flatMap((dir) => walk(join(dir, "scripts"), (n) => /\.(m?js|sh)$/.test(n) && notTest(n))),
  ...walk(join(root, ".githooks"), () => true),
  ...walk(join(root, ".github", "workflows"), (n) => /\.ya?ml$/.test(n)),
  ...walk(join(root, "docs"), (n) => /\.md$/.test(n)),
  ...[root, ...packageDirs].map((dir) => join(dir, "package.json")).filter((path) => existsSync(path)),
  join(root, "README.md"),
  join(root, "CONTRIBUTING.md"),
].map((path) => ({ name: relative(root, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));

/** A download piped into a shell or an interpreter, on one line or across a line continuation. */
const PIPE_TO_SHELL = /\b(?:curl|wget|Invoke-WebRequest|iwr|irm|Invoke-RestMethod)\b[^\n]*(?:\\\n[^\n]*)*\|\s*(?:sudo(?:\s+-\S+(?:\s+[\w,=]+)?)*\s+)?(?:(?:ba|z|da|k)?sh|python3?|node|perl|ruby|iex|Invoke-Expression)\b/i;
/** Process substitution or command substitution of a download, for example bash <(curl ...) or sh -c "$(curl ...)" */
const SUBSTITUTION = /\b(?:(?:ba|z|da)?sh|source|eval|\.)\s+(?:-\S+\s+)*["']?(?:<\(|\$\()\s*(?:curl|wget)\b/i;
/** The runners that fetch and run a package. Every flag is skipped, the first word after them is the package, or the command with -p or --package. */
const RUNNER = /(?<![\w./-])(?:npx|pnpx|bunx|pnpm\s+dlx|npm\s+exec|yarn\s+dlx)[ \t]+([^\n;&|)]*)/g;
const EXACT = /^(?:@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/;
const FLAGS_WITH_VALUE = new Set(["-p", "--package", "-c", "--call", "--workspace", "-w", "--registry", "--cache", "--userconfig"]);

function downloadAndRun(text: string): boolean {
  return PIPE_TO_SHELL.test(text) || SUBSTITUTION.test(text);
}

function unpinnedRunners(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(RUNNER)) {
    const words = m[1]!.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/["'`,]+$/g, "").replace(/^["'`]+/, "")).filter(Boolean);
    const packages: string[] = [];
    let command: string | undefined;
    for (let i = 0; i < words.length; i++) {
      const word = words[i]!;
      if (word.startsWith("-")) {
        const [flag, inline] = word.split("=", 2);
        if (flag === "-p" || flag === "--package") {
          const value = inline ?? words[++i];
          if (value) packages.push(value);
        } else if (inline === undefined && FLAGS_WITH_VALUE.has(flag!)) i++;
        continue;
      }
      command = word;
      break;
    }
    // With a package list the command runs from those packages, so the command itself is not a package name. Each listed package must be exact
    if (packages.length > 0) bad.push(...packages.filter((p) => !EXACT.test(p)));
    else if (command !== undefined && !EXACT.test(command)) bad.push(command);
  }
  return bad;
}

/** Every `uses:` that is not a local path or a docker digest must be a full 40 character commit SHA. */
function unpinnedActions(yaml: string): string[] {
  const bad: string[] = [];
  for (const m of yaml.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
    const ref = m[1]!;
    if (ref.startsWith("./")) continue;
    if (/^docker:\/\/\S+@sha256:[0-9a-f]{64}$/.test(ref)) continue;
    if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(ref)) bad.push(ref);
  }
  return bad;
}

describe("the detectors", () => {
  it("catch a download piped into a shell", () => {
    expect(downloadAndRun("curl -fsSL https://example.test/i.sh | sh")).toBe(true);
    expect(downloadAndRun("wget -qO- https://example.test/i.sh | sudo bash")).toBe(true);
    expect(downloadAndRun("curl -fsSL https://example.test/i.sh \\\n  | bash")).toBe(true);
    expect(downloadAndRun("irm https://example.test/i.ps1 | iex")).toBe(true);
    expect(downloadAndRun("bash <(curl -s https://example.test/i.sh)")).toBe(true);
    expect(downloadAndRun('sh -c "$(curl -fsSL https://example.test/i.sh)"')).toBe(true);
    expect(downloadAndRun("curl -fsSL https://example.test/i.sh | sudo -E bash")).toBe(true);
    expect(downloadAndRun("curl -fsSL https://example.test/i.sh | sudo -u root bash -s")).toBe(true);
    expect(downloadAndRun("curl -I https://example.test/")).toBe(false);
    expect(downloadAndRun("curl -fsSL https://example.test/a.tgz -o a.tgz && sha256sum -c a.sum")).toBe(false);
  });

  it("catch a package runner without an exact version", () => {
    expect(unpinnedRunners("npx some-tool")).toEqual(["some-tool"]);
    expect(unpinnedRunners("npx -y some-tool@latest")).toEqual(["some-tool@latest"]);
    expect(unpinnedRunners("pnpm dlx some-tool@^1.2.0 run")).toEqual(["some-tool@^1.2.0"]);
    expect(unpinnedRunners("npx @scope/tool")).toEqual(["@scope/tool"]);
    expect(unpinnedRunners("npx -p foo@1.0.0 bar")).toEqual([]);
    expect(unpinnedRunners("npx -p foo bar")).toEqual(["foo"]);
    expect(unpinnedRunners("npx --package=foo@^1.0.0 bar")).toEqual(["foo@^1.0.0"]);
    expect(unpinnedRunners("npx foo@1.2.3")).toEqual([]);
    expect(unpinnedRunners("pnpm exec foo")).toEqual([]);
    expect(unpinnedRunners("npx some-tool@1.2.3")).toEqual([]);
    expect(unpinnedRunners("npx -y @scope/tool@1.2.3 --flag")).toEqual([]);
  });

  it("catch an action that is not pinned to a full SHA", () => {
    expect(unpinnedActions("- uses: actions/checkout@v4")).toEqual(["actions/checkout@v4"]);
    expect(unpinnedActions("- uses: actions/checkout@main")).toEqual(["actions/checkout@main"]);
    expect(unpinnedActions(`- uses: actions/checkout@${"a".repeat(40)} # v4`)).toEqual([]);
    expect(unpinnedActions("- uses: ./.github/actions/local")).toEqual([]);
  });
});

describe("repository scripts, hooks, workflows and docs", () => {
  it("finds files to scan", () => {
    const names = targets.map((t) => t.name);
    expect(names).toContain("package.json");
    expect(names).toContain("scripts/check-local.sh");
    expect(names.some((n) => n.startsWith(".github/workflows/"))).toBe(true);
    expect(names.some((n) => n.startsWith(".githooks/"))).toBe(true);
    expect(names.some((n) => n.startsWith("packages/db/scripts/"))).toBe(true);
  });

  it("never downloads and runs code in one step", () => {
    expect(targets.filter((t) => downloadAndRun(t.text)).map((t) => t.name)).toEqual([]);
  });

  it("runs packages with npx, dlx or exec only at an exact version", () => {
    const bad = targets.flatMap((t) => unpinnedRunners(t.text).map((arg) => `${t.name}: ${arg}`));
    expect(bad).toEqual([]);
  });

  it("pins every GitHub Action to a full commit SHA", () => {
    const workflows = targets.filter((t) => t.name.startsWith(".github/workflows/"));
    expect(workflows.length).toBeGreaterThan(0);
    expect(workflows.flatMap((t) => unpinnedActions(t.text).map((ref) => `${t.name}: ${ref}`))).toEqual([]);
  });
});
