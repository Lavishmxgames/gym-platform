import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guard for the prompt injection review (issue 36, docs/prompt-injection.md, ADR 0042). There is no AI or LLM call in the repository today.
 * This test fails when one appears without a review, and when code starts to draw text as markup. An exception goes into an allowlist below with a written reason.
 * The scan reads source text and the package manifests, it does not run anything. Paths are built with `join` and written back with `/`, so it
 * works the same on Windows and on Linux.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "build", "coverage", ".turbo", ".git", ".claude", "Ejemplo referencia"]);

function walk(dir: string, accept: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, accept));
    else if (accept(name)) out.push(path);
  }
  return out;
}

/** The code without its comments, so a sentence that names a sink (a comment that says why `new Function` is not used) is not a sink */
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const rel = (path: string) => relative(ROOT, path).replaceAll("\\", "/");
const isTest = (name: string) => /\.test\.(ts|tsx|mjs)$/.test(name);
const sources = ["apps", "packages", "scripts"]
  .map((dir) => join(ROOT, dir))
  .filter(existsSync)
  .flatMap((dir) => walk(dir, (name) => /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(name) && !isTest(name) && !name.endsWith(".d.ts")))
  .map((path) => ({ name: rel(path), text: withoutComments(readFileSync(path, "utf8")) }));
const manifests = [join(ROOT, "package.json"), ...["apps", "packages"].map((dir) => join(ROOT, dir)).filter(existsSync).flatMap((dir) => walk(dir, (name) => name === "package.json"))].map((path) => ({
  name: rel(path),
  json: JSON.parse(readFileSync(path, "utf8")) as Record<string, Record<string, string> | undefined>,
}));

/** Packages that call a model, run an agent or give a model tools. Anything that matches needs a review and a line in the allowlist */
const AI_PACKAGE = /^(?:@anthropic-ai\/|@ai-sdk\/|@langchain\/|@google\/(?:generative-ai|genai)|@google-cloud\/(?:aiplatform|vertexai)|@mistralai\/|@huggingface\/|@azure\/openai|@aws-sdk\/client-bedrock|@modelcontextprotocol\/|@openrouter\/|@xenova\/|@vercel\/ai|openai$|ai$|langchain$|llamaindex$|cohere-ai$|groq-sdk$|replicate$|ollama$|together-ai$|litellm$|@sentry\/(?:ai|mcp))/;
/** Packages that turn text into HTML. Text of a file or of a model must not go through one without a review */
const MARKUP_PACKAGE = /^(?:react-markdown|marked|markdown-it|remark(?:-.*)?|rehype(?:-.*)?|@mdx-js\/.*|mdx-bundler|showdown|snarkdown|micromark.*|commonmark|dompurify|isomorphic-dompurify|sanitize-html|html-react-parser|parse5|htmlparser2|cheerio)$/;
/** Hosts and variables of AI services */
const AI_ENDPOINT = /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|openrouter\.ai|api\.mistral\.ai|api\.groq\.com|api\.cohere\.(?:ai|com)|api-inference\.huggingface\.co|bedrock-runtime\.|api\.together\.xyz|api\.x\.ai|api\.deepseek\.com|api\.perplexity\.ai|\.openai\.azure\.com|localhost:11434/i;
const AI_ENV = /\b(?:ANTHROPIC|OPENAI|GEMINI|GOOGLE_AI|MISTRAL|COHERE|GROQ|OPENROUTER|HUGGINGFACE|HF|AZURE_OPENAI|DEEPSEEK|XAI|PERPLEXITY|TOGETHER|REPLICATE|AI_GATEWAY)_(?:API_)?(?:KEY|TOKEN)\b/;
/** Ways to put text into a page as markup or to run it */
const MARKUP_SINK = /dangerouslySetInnerHTML|\.innerHTML\s*[+]?=|\.outerHTML\s*=|insertAdjacentHTML|document\.write(?:ln)?\s*\(|\bsrcdoc\s*=|\beval\s*\(|new\s+Function\s*\(|\bsetTimeout\s*\(\s*["'`]|\bsetInterval\s*\(\s*["'`]/;

/**
 * Reviewed exceptions, by file, with the reason. Empty today: the repository has no AI call and no markup sink. Adding an entry means that
 * the rules of docs/prompt-injection.md were checked for that file, in the pull request, by the owner.
 */
const ALLOW_AI_PACKAGE: Record<string, string> = {};
const ALLOW_MARKUP_PACKAGE: Record<string, string> = {};
const ALLOW_AI_ENDPOINT: Record<string, string> = {};
const ALLOW_MARKUP_SINK: Record<string, string> = {};

const allowedIn = (allow: Record<string, string>, name: string) => {
  const reason = allow[name];
  return reason !== undefined && reason.trim().length >= 20;
};

describe("no model call without a review", () => {
  it("finds the repository files it is meant to scan, on any operating system", () => {
    expect(sources.length).toBeGreaterThan(200);
    expect(manifests.map((manifest) => manifest.name)).toEqual(expect.arrayContaining(["package.json", "apps/web/package.json", "packages/shared/package.json", "packages/db/package.json"]));
    expect(sources.some((file) => file.name === "apps/web/src/proxy.ts")).toBe(true);
    expect(sources.every((file) => !file.name.includes("\\") && !file.name.includes("node_modules"))).toBe(true);
  });

  it("has no AI or LLM package in any package.json", () => {
    const found: string[] = [];
    for (const manifest of manifests) {
      for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
        for (const dependency of Object.keys(manifest.json[section] ?? {})) {
          if (AI_PACKAGE.test(dependency) && !allowedIn(ALLOW_AI_PACKAGE, `${manifest.name}:${dependency}`)) found.push(`${manifest.name}: ${dependency}`);
        }
      }
    }
    expect(found, "an AI package needs a review: docs/prompt-injection.md").toEqual([]);
  });

  it("imports no AI package and calls no AI service in the source", () => {
    const found: string[] = [];
    for (const file of sources) {
      for (const match of file.text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["']([^"']+)["']/g)) {
        if (AI_PACKAGE.test(match[1] ?? "") && !allowedIn(ALLOW_AI_PACKAGE, file.name)) found.push(`${file.name}: imports ${match[1]}`);
      }
      if (AI_ENDPOINT.test(file.text) && !allowedIn(ALLOW_AI_ENDPOINT, file.name)) found.push(`${file.name}: names an AI service host`);
      if (AI_ENV.test(file.text) && !allowedIn(ALLOW_AI_ENDPOINT, file.name)) found.push(`${file.name}: reads the key of an AI service`);
    }
    expect(found, "an AI call needs a review: docs/prompt-injection.md").toEqual([]);
  });

  it("has no AI package anywhere in the lockfile, transitive packages included", () => {
    const lock = readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8");
    const names = new Set([...lock.matchAll(/^ {2}'?((?:@[^/\s'@]+\/)?[^@\s'/][^@\s']*)@\d/gm)].map((match) => match[1]!));
    expect(names.size, "the lockfile lists packages").toBeGreaterThan(100);
    expect([...names].filter((name) => AI_PACKAGE.test(name)), "an AI package in the lockfile needs a review: docs/prompt-injection.md").toEqual([]);
  });

  it("has no key of an AI service in the example environment file", () => {
    const example = readFileSync(join(ROOT, ".env.example"), "utf8");
    expect(example).not.toMatch(AI_ENV);
  });
});

describe("no text drawn as markup without a review", () => {
  it("has no markdown or HTML library in any package.json", () => {
    const found: string[] = [];
    for (const manifest of manifests) {
      for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
        for (const dependency of Object.keys(manifest.json[section] ?? {})) {
          if (MARKUP_PACKAGE.test(dependency) && !allowedIn(ALLOW_MARKUP_PACKAGE, `${manifest.name}:${dependency}`)) found.push(`${manifest.name}: ${dependency}`);
        }
      }
    }
    expect(found, "text that becomes HTML needs a review: docs/prompt-injection.md").toEqual([]);
  });

  it("has no dangerouslySetInnerHTML, innerHTML, document.write, eval or new Function in the source", () => {
    const found = sources.filter((file) => MARKUP_SINK.test(file.text) && !allowedIn(ALLOW_MARKUP_SINK, file.name)).map((file) => file.name);
    expect(found, "a markup sink needs a review: docs/prompt-injection.md").toEqual([]);
  });

  it("keeps every allowlist entry honest: a file that exists and a reason of at least 20 characters", () => {
    for (const allow of [ALLOW_AI_PACKAGE, ALLOW_MARKUP_PACKAGE, ALLOW_AI_ENDPOINT, ALLOW_MARKUP_SINK]) {
      for (const [name, reason] of Object.entries(allow)) {
        expect(reason.trim().length, name).toBeGreaterThanOrEqual(20);
        expect(existsSync(join(ROOT, name.split(":")[0]!)), name).toBe(true);
      }
    }
  });

  it("notices a sink when one is written (the pattern works)", () => {
    expect(MARKUP_SINK.test("<div dangerouslySetInnerHTML={{ __html: text }} />")).toBe(true);
    expect(MARKUP_SINK.test("el.innerHTML = value")).toBe(true);
    expect(MARKUP_SINK.test("eval(code)")).toBe(true);
    expect(MARKUP_SINK.test("const retrieval = 1; evaluate(x)")).toBe(false);
    expect(AI_PACKAGE.test("@anthropic-ai/sdk")).toBe(true);
    expect(AI_PACKAGE.test("ai")).toBe(true);
    expect(AI_PACKAGE.test("zod")).toBe(false);
    expect(AI_PACKAGE.test("aitch")).toBe(false);
    expect(AI_ENDPOINT.test("https://api.openai.com/v1/chat")).toBe(true);
    expect(AI_ENV.test("process.env.ANTHROPIC_API_KEY")).toBe(true);
    expect(MARKUP_PACKAGE.test("react-markdown")).toBe(true);
  });
});
