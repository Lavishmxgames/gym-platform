// Checks that every English document has a Spanish counterpart and that both start with a link to each other.
// Run from the repository root: node scripts/check-docs-pairs.mjs
//
// Rules:
// * NAME.md needs NAME.es.md next to it, and NAME.es.md needs NAME.md
// * Within the first 5 lines, NAME.md has a line that starts with "Español:" and links to NAME.es.md
// * Within the first 5 lines, NAME.es.md has a line that starts with "English:" and links to NAME.md
// * The link target must resolve to the real counterpart file, so a link to a wrong folder fails
//
// Checked: every .md file under docs, plus README and CONTRIBUTING (both languages) at the root.
//
// Exempt, because they are data or templates and not documents to read:
// * docs/examples, sample import files for the app
// * docs/adr/0000-template.md, the template that new ADRs are copied from
//
// Not wired into CI yet. The owner decides when.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const EXEMPT_DIRS = ["docs/examples"];
const EXEMPT_FILES = ["docs/adr/0000-template.md"];
const LINK_LINES = 5;
const ROOT_FILES = ["README.md", "README.es.md", "CONTRIBUTING.md", "CONTRIBUTING.es.md"];

const toPosix = (path) => relative(root, path).split(sep).join("/");

function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (entry.endsWith(".md")) found.push(full);
  }
  return found;
}

const isExempt = (posix) => EXEMPT_FILES.includes(posix) || EXEMPT_DIRS.some((dir) => posix.startsWith(`${dir}/`));
const baseName = (path) => path.split("/").pop();

/** Returns the list of problems found for the given repository files (paths relative to the root, with forward slashes). */
export function checkPairs(files, read, exists) {
  const problems = [];
  for (const file of files) {
    const isSpanish = file.endsWith(".es.md");
    const other = isSpanish ? file.replace(/\.es\.md$/, ".md") : file.replace(/\.md$/, ".es.md");
    if (!exists(other)) {
      problems.push(`${file}: missing counterpart ${other}`);
      continue;
    }
    const prefix = isSpanish ? "English:" : "Español:";
    const head = read(file).replace(/^\uFEFF/, "").split(/\r?\n/).slice(0, LINK_LINES);
    const linkLine = head.find((line) => line.startsWith(prefix));
    if (linkLine === undefined) {
      problems.push(`${file}: the first ${LINK_LINES} lines must have a line that starts with "${prefix}" and links to ${baseName(other)}`);
      continue;
    }
    const targets = [...linkLine.matchAll(/\]\(([^)]+)\)/g)].map((match) => posix.normalize(posix.join(posix.dirname(file), match[1])));
    if (!targets.includes(other)) {
      problems.push(`${file}: the link on the "${prefix}" line must point to ${other}`);
    }
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = [...walk(join(root, "docs")).map(toPosix), ...ROOT_FILES.filter((name) => existsSync(join(root, name)))].filter(
    (file) => !isExempt(file),
  );
  const problems = checkPairs(
    files,
    (file) => readFileSync(join(root, file), "utf8"),
    (file) => existsSync(join(root, file)),
  );
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    console.error(`${problems.length} problem(s) found.`);
    process.exit(1);
  }
  console.log(`Docs pairs OK (${files.length} files checked).`);
}
