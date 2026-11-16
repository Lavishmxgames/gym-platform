import { L } from "./support/app";
import { test as setup } from "./support/fixtures";

// `next dev` compiles a route on its first request, and that can take longer than the 20 s of an assertion (issue 56). This step visits
// every route family the specs use once, before any timing sensitive assertion, so a cold compile never counts against a flow.
// It only reads: it creates no data, it signs in with the session of the desktop account and it goes through the same guarded page
// (and so the same QAE guard) as the flows. A page that answers 404 or redirects is fine, the route was compiled to answer.
const NONE = "00000000-0000-4000-8000-000000000000";

const routes = [
  "/login",
  "/app",
  "/app/consent",
  "/app/check-in",
  "/app/check-in?date=2000-01-01",
  "/app/programs",
  "/app/programs/new",
  "/app/programs/import",
  "/app/programs/history",
  "/app/programs/exercises",
  "/app/programs/exercises/new",
  `/app/programs/exercises/${NONE}`,
  `/app/programs/exercises/${NONE}/edit`,
  `/app/programs/${NONE}`,
  `/app/programs/${NONE}/sessions/${NONE}`,
  "/app/log",
  `/app/log/${NONE}`,
  "/app/progress",
  `/app/progress/${NONE}`,
  "/app/maxes",
  "/app/account",
  "/app/settings",
  "/app/nutrition",
  "/app/nutrition/log",
  "/app/nutrition/foods",
  "/app/nutrition/menus",
  "/app/nutrition/targets",
];

setup("compile the routes of the specs once", async ({ page }) => {
  // The first compiles are the slow ones: this is the one place where a long wait is expected, so it has its own budget
  setup.setTimeout(600_000);
  for (const route of routes) {
    await setup.step(`warm ${route.replace(NONE, ":id")}`, async () => {
      const response = await page.goto(`${L}${route}`, { waitUntil: "load", timeout: 180_000 });
      // A 404 or a redirect is fine, a server error is worth a line (only the status and the route with the id masked)
      const status = response?.status() ?? 0;
      if (status >= 500) console.warn(`warmup: ${route.replaceAll(NONE, ":id")} answered ${status}`);
    });
  }
});
