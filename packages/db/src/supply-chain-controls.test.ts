import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Guard for docs/supply-chain.md and ADR 0033: the controls that defend the install and the CI against an infected package or action.
// It reads files only. It cannot see GitHub settings, those are in the owner checklist of docs/supply-chain.md.

const root = join(import.meta.dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const exists = (path: string) => existsSync(join(root, path));

const workspace = read("pnpm-workspace.yaml");
const lockfile = read("pnpm-lock.yaml");
const codeowners = read(".github/CODEOWNERS");
const dependabot = read(".github/dependabot.yml");

const manifests = ["package.json", ...["apps", "packages"].flatMap((group) => readdirSync(join(root, group)).map((name) => `${group}/${name}/package.json`))]
  .filter(exists)
  .map((path) => ({ path, json: JSON.parse(read(path)) as Record<string, unknown> }));

const workflows = readdirSync(join(root, ".github", "workflows"))
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: read(`.github/workflows/${name}`) }));

/** The actions the repository allows, a copy of Settings, Actions, General. Owner checklist: keep it equal to the setting. */
const ALLOWED_OWNERS = ["actions", "github"]; // "Allow actions created by GitHub"
const ALLOWED_ACTIONS = ["gitleaks/gitleaks-action", "pnpm/action-setup"]; // "Allow specified actions", patterns with @*

/** Dependencies pinned to an exact version by ADR 0033. Each raise is reviewed by hand. */
const EXACT_PINS: Record<string, string[]> = {
  "apps/web/package.json": ["next-intl", "@playwright/test", "jsdom"],
};

/** Lifecycle scripts that run on the machine of whoever installs or packs the repository. */
const LIFECYCLE = ["preinstall", "install", "postinstall", "prepare", "prepublish", "prepublishOnly", "prepack", "postpack"];

/** A dependency spec that does not come from the npm registry. The workspace protocol is local and allowed. */
const NON_REGISTRY = /^(?:git(?:\+\w+)?:|github:|gitlab:|bitbucket:|https?:|file:|link:|portal:|[\w.-]+\/[\w.-]+(?:#.*)?$)/;

function allowBuilds(text: string): Record<string, boolean> {
  const block = /^allowBuilds:\n((?:[ \t]+.*\n?|\n)*)/m.exec(text)?.[1] ?? "";
  const out: Record<string, boolean> = {};
  for (const m of block.matchAll(/^[ \t]+["']?([^\s"':]+(?::[^\s"']+)?|@[^\s"':]+)["']?:\s*(true|false)\s*$/gm)) out[m[1]!] = m[2] === "true";
  return out;
}

/** Names of the entries of allowBuilds that have no comment line right above them. */
function allowBuildsWithoutReason(text: string): string[] {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^allowBuilds:/.test(l));
  const bad: string[] = [];
  for (let i = start + 1; i < lines.length && (/^\s/.test(lines[i]!) || lines[i] === ""); i++) {
    const m = /^\s+["']?([^\s"']+?)["']?:\s*(?:true|false)\s*$/.exec(lines[i]!);
    if (m && !/^\s*#/.test(lines[i - 1] ?? "")) bad.push(m[1]!);
  }
  return bad;
}

/** Every `uses:` with its trailing comment. */
function usesLines(yaml: string): { ref: string; comment: string }[] {
  return [...yaml.matchAll(/^\s*-?\s*uses:\s*(\S+)[ \t]*(?:#[ \t]*(.*))?$/gm)].map((m) => ({ ref: m[1]!, comment: m[2] ?? "" }));
}

function notAllowed(ref: string): boolean {
  if (ref.startsWith("./")) return false;
  const name = ref.split("@")[0]!;
  return !(ALLOWED_OWNERS.includes(name.split("/")[0]!) || ALLOWED_ACTIONS.includes(name));
}

/** The jobs of a workflow with their text. */
function jobsOf(yaml: string): { id: string; text: string }[] {
  const section = yaml.split(/^jobs:\s*$/m)[1] ?? "";
  const parts = section.split(/^ {2}([\w-]+):\s*$/m);
  const out: { id: string; text: string }[] = [];
  for (let i = 1; i < parts.length; i += 2) out.push({ id: parts[i]!, text: parts[i + 1] ?? "" });
  return out;
}

function hasTopPermissions(yaml: string): boolean {
  return /^permissions:\s*(?:\n|$)/m.test(yaml.split(/^jobs:\s*$/m)[0]!);
}

describe("install scripts and release age", () => {
  it("waits at least 24 hours for a new version", () => {
    const m = /^minimumReleaseAge:\s*(\d+)\s*(?:#.*)?$/m.exec(workspace);
    expect(m, "minimumReleaseAge is missing").not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(1440);
    expect(workspace).not.toMatch(/^minimumReleaseAgeExclude/m);
  });

  it("denies every install script, each entry with a written reason", () => {
    const entries = allowBuilds(workspace);
    expect(Object.keys(entries).length).toBeGreaterThan(0);
    expect(Object.entries(entries).filter(([, allowed]) => allowed).map(([name]) => name)).toEqual([]);
    expect(allowBuildsWithoutReason(workspace)).toEqual([]);
    expect(workspace).not.toMatch(/^\s*(?:dangerouslyAllowAllBuilds|onlyBuiltDependencies|neverBuiltDependencies|ignoreScripts)\b/m);
  });

  it("has no package with an install script that is not listed in allowBuilds", () => {
    const store = join(root, "node_modules", ".pnpm");
    if (!existsSync(store)) return; // Nothing installed here, CI installs first
    const listed = Object.keys(allowBuilds(workspace));
    const found = new Set<string>();
    for (const dir of readdirSync(store)) {
      const modules = join(store, dir, "node_modules");
      if (!existsSync(modules)) continue;
      for (const entry of readdirSync(modules)) {
        const names = entry.startsWith("@") ? readdirSync(join(modules, entry)).map((n) => `${entry}/${n}`) : [entry];
        for (const name of names) {
          const file = join(modules, name, "package.json");
          if (!existsSync(file)) continue;
          const scripts = (JSON.parse(readFileSync(file, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
          if (["preinstall", "install", "postinstall"].some((key) => scripts[key])) found.add(name);
        }
      }
    }
    expect([...found].filter((name) => !listed.includes(name))).toEqual([]);
  });

  it("has no lifecycle script in our own package.json files", () => {
    const bad = manifests.flatMap(({ path, json }) => LIFECYCLE.filter((key) => key in ((json.scripts as object | undefined) ?? {})).map((key) => `${path}: ${key}`));
    expect(bad).toEqual([]);
  });
});

describe("dependency sources", () => {
  it("has only registry or workspace dependencies", () => {
    const bad: string[] = [];
    for (const { path, json } of manifests) {
      for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
        for (const [name, spec] of Object.entries((json[field] as Record<string, string> | undefined) ?? {})) {
          if (spec.startsWith("workspace:")) continue;
          if (NON_REGISTRY.test(spec)) bad.push(`${path}: ${name}@${spec}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("keeps the exact pins of ADR 0033", () => {
    for (const [path, names] of Object.entries(EXACT_PINS)) {
      const json = manifests.find((m) => m.path === path)!.json;
      const all = { ...(json.dependencies as object), ...(json.devDependencies as object) } as Record<string, string>;
      for (const name of names) expect(all[name], `${path}: ${name}`).toMatch(/^\d+\.\d+\.\d+$/);
    }
    const root_ = manifests.find((m) => m.path === "package.json")!.json;
    expect(root_.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
  });

  it("uses no registry setting other than the npm registry", () => {
    expect(workspace).not.toMatch(/^\s*(?:registry|registries|@[\w-]+:registry)\s*:/m);
    expect(exists(".npmrc") ? read(".npmrc") : "").not.toMatch(/registry\s*=(?!\s*https:\/\/registry\.npmjs\.org\/?\s*$)/m);
  });

  it("resolves every locked package from the npm registry by integrity only", () => {
    const resolutions = [...lockfile.matchAll(/^\s+resolution:\s*(.*)$/gm)].map((m) => m[1]!);
    expect(resolutions.length).toBeGreaterThan(0);
    // A tarball URL, a git repository or a directory in a resolution is a package that does not come from the registry
    expect(resolutions.filter((r) => !/^\{integrity: sha512-[A-Za-z0-9+/=]+\}$/.test(r))).toEqual([]);
    expect(lockfile).not.toMatch(/^\s+(?:tarball|repo|commit|directory):/m);
    expect(lockfile.split("\n").filter((l) => !/^\s+deprecated:/.test(l) && /https?:\/\//.test(l))).toEqual([]);
    const specs = [...lockfile.matchAll(/^\s+version:\s*(.*)$/gm)].map((m) => m[1]!);
    expect(specs.filter((v) => /^(?:git|https?|file|github)/.test(v) || (v.startsWith("link:") && !v.startsWith("link:../")))).toEqual([]);
  });
});

describe("GitHub Actions workflows", () => {
  it("finds workflows", () => {
    expect(workflows.map((w) => w.name)).toEqual(expect.arrayContaining(["ci.yml", "policy.yml", "security.yml"]));
  });

  it("pins every action to a full SHA with the version in a comment", () => {
    const bad: string[] = [];
    for (const { name, text } of workflows) {
      for (const { ref, comment } of usesLines(text)) {
        if (ref.startsWith("./")) continue;
        if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(ref)) bad.push(`${name}: ${ref} is not a full SHA`);
        else if (!/^v\d+(?:\.\d+){0,2}\b/.test(comment)) bad.push(`${name}: ${ref} has no version comment`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("uses only actions on the allowed list of the repository", () => {
    const bad = workflows.flatMap(({ name, text }) => usesLines(text).filter(({ ref }) => notAllowed(ref)).map(({ ref }) => `${name}: ${ref}`));
    expect(bad).toEqual([]);
  });

  it("sets explicit least privilege permissions and never write access", () => {
    const bad: string[] = [];
    for (const { name, text } of workflows) {
      const top = hasTopPermissions(text);
      for (const job of jobsOf(text)) if (!top && !/^ {4}permissions:/m.test(job.text)) bad.push(`${name}: job ${job.id} has no permissions`);
      if (/permissions:\s*(?:write-all|read-all)\b/.test(text)) bad.push(`${name}: a blanket permission`);
      if (/^\s+[\w-]+:\s*write\s*$/m.test(text)) bad.push(`${name}: a write permission, add it to the guard with a written reason`);
    }
    expect(bad).toEqual([]);
  });

  it("never runs code of a pull request with the rights of the base branch", () => {
    for (const { name, text } of workflows) {
      expect(text, name).not.toMatch(/^\s*(?:pull_request_target|workflow_run)\s*:/m);
      expect(text, name).not.toMatch(/^\s*-\s*(?:pull_request_target|workflow_run)\s*$/m);
    }
  });

  it("exposes no secret except the automatic token", () => {
    const secrets = workflows.flatMap(({ name, text }) => [...text.matchAll(/\bsecrets\.([A-Za-z0-9_]+)/g)].map((m) => `${name}: ${m[1]}`));
    expect(secrets.filter((s) => !s.endsWith(": GITHUB_TOKEN"))).toEqual([]);
  });

  it("does not keep the token in the checkout", () => {
    const bad: string[] = [];
    for (const { name, text } of workflows) {
      const steps = text.split(/^\s*- (?=name:|uses:|run:|id:)/m);
      for (const step of steps) if (/^\s*(?:name:[^\n]*\n\s*)?uses:\s*actions\/checkout@|\n\s*uses:\s*actions\/checkout@|^uses:\s*actions\/checkout@/.test(step) && !/persist-credentials:\s*false/.test(step)) bad.push(name);
    }
    expect(bad).toEqual([]);
  });

  it("installs with a frozen lockfile and never with a bare install", () => {
    const bad: string[] = [];
    for (const { name, text } of workflows) {
      for (const m of text.matchAll(/\bpnpm\s+(?:install|i|add)\b[^\n]*/g)) if (!/--frozen-lockfile/.test(m[0])) bad.push(`${name}: ${m[0]}`);
      expect(text, name).not.toMatch(/\bnpm\s+(?:install|i|ci)\b|\byarn\s+install\b/);
    }
    expect(bad).toEqual([]);
  });

  it("audits dependencies and their registry signatures every week", () => {
    const security = workflows.find((w) => w.name === "security.yml")!.text;
    expect(security).toMatch(/schedule:\s*\n\s*-\s*cron:/);
    expect(security).toMatch(/pnpm audit --audit-level high/);
    expect(security).toMatch(/pnpm audit signatures/);
  });
});

describe("Dependabot and CODEOWNERS", () => {
  const blocks = dependabot.split(/^ {2}- package-ecosystem:/m).slice(1);

  it("watches npm and github-actions every week with a cooldown", () => {
    const ecosystems = blocks.map((b) => /^\s*"?([\w-]+)"?/.exec(b)![1]);
    expect(ecosystems).toEqual(expect.arrayContaining(["npm", "github-actions"]));
    for (const block of blocks) {
      expect(block).toMatch(/interval:\s*"weekly"/);
      expect(block).toMatch(/cooldown:\s*\n\s*default-days:\s*[1-9]/);
      expect(block).toMatch(/groups:/);
    }
  });

  it("keeps the auth and data clients out of the group so each raise is reviewed alone", () => {
    const npm = blocks.find((b) => /^\s*"npm"/.test(b))!;
    for (const name of ["next-intl", "@playwright/test", "jsdom", "@supabase/*", "postgres", "drizzle-orm"]) expect(npm).toContain(`"${name}"`);
  });

  it("makes the owner review workflows, tool configuration, manifests and the lockfile", () => {
    const owned = new Set(codeowners.split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.split(/\s+/)[0]));
    for (const path of ["/.github/", "/pnpm-workspace.yaml", "/pnpm-lock.yaml", "/package.json", "/apps/*/package.json", "/packages/*/package.json", "/scripts/", "/.githooks/"]) {
      expect(owned.has(path), path).toBe(true);
    }
    expect(codeowners).toMatch(/^\* @Lavishmxgames$/m);
  });
});

describe("the daily review table", () => {
  it("lists every direct dependency in docs/supply-chain.md and its Spanish counterpart", () => {
    const names = new Set(manifests.flatMap(({ json }) => ["dependencies", "devDependencies"].flatMap((field) => Object.keys((json[field] as Record<string, string> | undefined) ?? {}))));
    names.delete("@gym/shared");
    for (const doc of ["docs/supply-chain.md", "docs/supply-chain.es.md"]) {
      const text = read(doc);
      expect([...names].filter((name) => !text.includes(`\`${name}\``)), doc).toEqual([]);
    }
  });
});

describe("the detectors", () => {
  it("find an action without a version comment or outside the list", () => {
    const sha = "a".repeat(40);
    expect(usesLines(`- uses: evil/thing@${sha}`).filter(({ ref }) => notAllowed(ref))).toHaveLength(1);
    expect(usesLines(`- uses: actions/checkout@${sha} # v7`)).toEqual([{ ref: `actions/checkout@${sha}`, comment: "v7" }]);
    expect(usesLines(`- uses: actions/checkout@${sha}`)[0]!.comment).toBe("");
  });

  it("find a job without permissions", () => {
    const yaml = "name: x\njobs:\n  a:\n    runs-on: x\n  b:\n    permissions:\n      contents: read\n";
    expect(hasTopPermissions(yaml)).toBe(false);
    expect(jobsOf(yaml).map((j) => [j.id, /^ {4}permissions:/m.test(j.text)])).toEqual([["a", false], ["b", true]]);
    expect(hasTopPermissions("permissions:\n  contents: read\njobs:\n  a:\n    runs-on: x\n")).toBe(true);
  });

  it("find an install script that is allowed and one without a reason", () => {
    expect(allowBuilds("allowBuilds:\n  esbuild: true\n  \"@swc/core\": false\nother: 1\n")).toEqual({ esbuild: true, "@swc/core": false });
    expect(allowBuildsWithoutReason("allowBuilds:\n  # why\n  a: false\n  b: false\n")).toEqual(["b"]);
  });

  it("find a dependency that does not come from the registry", () => {
    for (const spec of ["git+https://example.test/a.git", "github:user/repo", "user/repo", "https://example.test/a.tgz", "file:../a", "link:../a"]) expect(NON_REGISTRY.test(spec), spec).toBe(true);
    for (const spec of ["^1.2.3", "1.2.3", "~2.0.0", "latest", "npm:other@^1.0.0"]) expect(NON_REGISTRY.test(spec), spec).toBe(false);
  });
});
