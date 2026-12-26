// The inventory of everything a person can call by hand: every server action and every route handler (issue 38). Server actions are public
// HTTP endpoints, anything the screen hides can be posted. apps/web/src/backend-attacks.test.ts fails when an action or a route exists that is not
// listed here, when an entry has no reason written, and it calls every action without a session and with hostile ids. The table of the same
// facts for people is in docs/security.md. Adding an entry is a security review: say where each protection is enforced.

export type ActionEntry = {
  file: string;
  /** `required`: refuses without a valid session (getUser, which asks Supabase). `public`: meant for signed out people, protected another way */
  session: "required" | "public";
  /** Form fields that carry an id. The test fills each with hostile text, nothing of it may reach the database */
  ids: string[];
  /** Where the ownership of the data is enforced. Always the database (row level security or a function using auth.uid()), the action adds its own filter */
  ownership: string;
  /** What limits abuse of the action */
  abuse: string;
};

const SIGNED_IN = "required" as const;
const RLS = "RLS of the table, the action also filters by the session user";
const FN = "function with auth.uid() inside, the action sends only the id";
const CAPS = "row caps and size limits in the database";
const RATE = "write rate limit in the database (migration 0050, ADR 0046)";

/** The role gate: no action needs coach or admin. Every one acts only on the rows of the signed in person, so there is nothing to elevate to */
export const ACTIONS: Record<string, ActionEntry> = {
  updatePasswordAction: { file: "account.ts", session: SIGNED_IN, ids: [], ownership: "auth.updateUser acts on the session user only", abuse: "shared password policy checked on the server before the proof, current password proof, attempt counter in the database, CAPTCHA when on" },
  changeEmailAction: { file: "account.ts", session: SIGNED_IN, ids: [], ownership: "auth.updateUser acts on the session user only", abuse: "current password proof, attempt counter in the database, CAPTCHA when on" },
  eraseAccountAction: { file: "account.ts", session: SIGNED_IN, ids: [], ownership: "erase_my_account acts on auth.uid(), the last admin is kept", abuse: "current password proof, fresh sign in, attempt counter, CAPTCHA when on" },
  signInAction: { file: "auth.ts", session: "public", ids: [], ownership: "none, it creates the session", abuse: "limit per account and per address in the database (migration 0049), Supabase rate limits and CAPTCHA when on, same answer and the same wait for any wrong email or password" },
  signUpAction: { file: "auth.ts", session: "public", ids: [], ownership: "none, it creates the account", abuse: "invite only pilot, Supabase rate limits and CAPTCHA, shared password policy checked before Supabase, same calm answer for any email" },
  requestPasswordResetAction: { file: "auth.ts", session: "public", ids: [], ownership: "none, same answer for any email", abuse: "limit per account and per address in the database (migration 0049), Supabase email rate limit and CAPTCHA when on" },
  signOutAction: { file: "auth.ts", session: "public", ids: [], ownership: "closes the session of the caller, nothing else", abuse: "none needed" },
  saveCheckInAction: { file: "check-in.ts", session: SIGNED_IN, ids: [], ownership: FN, abuse: `${CAPS}, day window of 14 days, ${RATE}` },
  saveWeeklyWeightAction: { file: "check-in.ts", session: SIGNED_IN, ids: [], ownership: RLS, abuse: `${CAPS}, day window, ${RATE}` },
  deleteCheckInAction: { file: "check-in.ts", session: SIGNED_IN, ids: ["checkInId"], ownership: RLS, abuse: "only deletes the own row" },
  recordConsentAction: { file: "consent.ts", session: SIGNED_IN, ids: [], ownership: FN, abuse: "idempotent, the database keeps the first date" },
  createExerciseAction: { file: "exercises.ts", session: SIGNED_IN, ids: [], ownership: "RLS lets a person insert only a private row of their own, the owner is never read from the form", abuse: `${CAPS}, ${RATE}` },
  updateExerciseAction: { file: "exercises.ts", session: SIGNED_IN, ids: ["exerciseId"], ownership: "RLS, and an own private exercise only (created_by and is_public filters)", abuse: `${CAPS}, ${RATE}` },
  deleteExerciseAction: { file: "exercises.ts", session: SIGNED_IN, ids: ["exerciseId"], ownership: "delete_own_exercise (invoker, own private only)", abuse: "confirmation field, fixed errors" },
  mergeExerciseAction: { file: "exercises.ts", session: SIGNED_IN, ids: ["exerciseId", "targetId"], ownership: "merge_own_exercise (invoker, own rows only)", abuse: "confirmation field, atomic function" },
  addMaxAction: { file: "maxes.ts", session: SIGNED_IN, ids: ["exerciseId", "barId"], ownership: RLS, abuse: `${CAPS}, ${RATE}` },
  saveEstimateAction: { file: "maxes.ts", session: SIGNED_IN, ids: ["exerciseId"], ownership: RLS, abuse: `${CAPS}, ${RATE}` },
  correctMaxAction: { file: "maxes.ts", session: SIGNED_IN, ids: ["correctsId", "barId"], ownership: "RLS, and the corrected row must be the own one", abuse: `${CAPS}, ${RATE}` },
  deleteMaxAction: { file: "maxes.ts", session: SIGNED_IN, ids: ["maxId"], ownership: RLS, abuse: "only deletes the own row" },
  createFoodAction: { file: "nutrition-foods.ts", session: SIGNED_IN, ids: [], ownership: "RLS, created_by is the session user, never read from the form", abuse: `${CAPS}, ${RATE}` },
  updateFoodAction: { file: "nutrition-foods.ts", session: SIGNED_IN, ids: ["foodId"], ownership: "update_food_with_portions, created_by filter and RLS", abuse: `${CAPS}, ${RATE}` },
  deleteFoodAction: { file: "nutrition-foods.ts", session: SIGNED_IN, ids: ["foodId"], ownership: "created_by filter and RLS", abuse: "only deletes the own row" },
  previewNutritionImportAction: { file: "nutrition-import.ts", session: SIGNED_IN, ids: [], ownership: "reads only, through RLS", abuse: "size limit of the pasted text" },
  saveImportedMenuAction: { file: "nutrition-import.ts", session: SIGNED_IN, ids: [], ownership: "the menu create function, auth.uid() inside", abuse: `${CAPS}, ${RATE}` },
  saveImportedTargetsAction: { file: "nutrition-import.ts", session: SIGNED_IN, ids: [], ownership: "RLS, user_id is the session user", abuse: `${CAPS}, ${RATE}` },
  saveLogEntryAction: { file: "nutrition-log.ts", session: SIGNED_IN, ids: ["foodId", "portionId"], ownership: "RLS, the food and the portion must be the own ones", abuse: `${CAPS}, ${RATE}` },
  updateLogEntryAction: { file: "nutrition-log.ts", session: SIGNED_IN, ids: ["entryId", "foodId", "portionId"], ownership: "RLS and the user_id filter", abuse: `${CAPS}, ${RATE}` },
  deleteLogEntryAction: { file: "nutrition-log.ts", session: SIGNED_IN, ids: ["entryId"], ownership: "RLS and the user_id filter", abuse: "only deletes the own row" },
  addWaterAction: { file: "nutrition-log.ts", session: SIGNED_IN, ids: [], ownership: "RLS, user_id is the session user", abuse: `${CAPS}, ${RATE}` },
  deleteWaterAction: { file: "nutrition-log.ts", session: SIGNED_IN, ids: ["waterId"], ownership: "RLS and the user_id filter", abuse: "only deletes the own row" },
  activateMenuAction: { file: "nutrition-menus.ts", session: SIGNED_IN, ids: ["planId"], ownership: FN, abuse: `one active menu, atomic function, ${RATE}` },
  finishMenuAction: { file: "nutrition-menus.ts", session: SIGNED_IN, ids: ["planId"], ownership: FN, abuse: `atomic function, ${RATE}` },
  removeMenuAction: { file: "nutrition-menus.ts", session: SIGNED_IN, ids: ["planId"], ownership: "the menu remove function (invoker) and the delete policy", abuse: "only deletes the own row" },
  removeSavedMenuAction: { file: "nutrition-menus.ts", session: SIGNED_IN, ids: ["planId"], ownership: "the menu remove function (invoker) and the delete policy", abuse: "only deletes the own row" },
  copyMenuLineToLogAction: { file: "nutrition-menus.ts", session: SIGNED_IN, ids: ["lineId"], ownership: "RLS reads the own line, the insert is the own log row", abuse: `${CAPS}, ${RATE}` },
  saveTargetGroupAction: { file: "nutrition-targets.ts", session: SIGNED_IN, ids: [], ownership: "RLS, user_id is the session user", abuse: `${CAPS}, ${RATE}` },
  updateTargetAction: { file: "nutrition-targets.ts", session: SIGNED_IN, ids: ["targetId"], ownership: "RLS and the user_id filter", abuse: `${CAPS}, ${RATE}` },
  deleteTargetAction: { file: "nutrition-targets.ts", session: SIGNED_IN, ids: ["targetId"], ownership: "RLS and the user_id filter", abuse: "only deletes the own row" },
  activateNutritionAction: { file: "nutrition.ts", session: SIGNED_IN, ids: [], ownership: "RLS, user_id is the session user", abuse: `idempotent, ${RATE}` },
  saveNutritionPreferencesAction: { file: "nutrition.ts", session: SIGNED_IN, ids: [], ownership: "RLS, user_id is the session user", abuse: `idempotent, ${RATE}` },
  saveProfileAction: { file: "profile.ts", session: SIGNED_IN, ids: [], ownership: "RLS, the update is filtered by the session id, role and consent columns have no grant", abuse: `${CAPS}, ${RATE}` },
  importProgramAction: { file: "program-import.ts", session: SIGNED_IN, ids: [], ownership: "create_program, auth.uid() inside", abuse: `text size limit, caps in the database, ${RATE}` },
  createProgramAction: { file: "programs.ts", session: SIGNED_IN, ids: [], ownership: "create_program, auth.uid() inside", abuse: `text size limit, caps in the database, ${RATE}` },
  deleteProgramAction: { file: "programs.ts", session: SIGNED_IN, ids: ["programId"], ownership: "RLS and the user_id filter", abuse: "only deletes the own row" },
  activateProgramAction: { file: "programs.ts", session: SIGNED_IN, ids: ["programId"], ownership: FN, abuse: `one active program, atomic function, ${RATE}` },
  finishProgramAction: { file: "programs.ts", session: SIGNED_IN, ids: ["programId"], ownership: FN, abuse: `atomic function, ${RATE}` },
  verifySecondFactorAction: { file: "second-factor.ts", session: SIGNED_IN, ids: [], ownership: "auth.mfa.challengeAndVerify acts on the session user, the factor must be a verified one of that user (checked against the user that getUser returned). Coach reads and role changes need the claim aal2 in the database (migration 0051)", abuse: "six digits only, fixed answers, Supabase limits the tries of a code. factorId is checked as a UUID and as a factor of the person before it reaches the auth service (second-factor.test.ts)" },
  startEnrollmentAction: { file: "two-factor.ts", session: SIGNED_IN, ids: [], ownership: "auth.mfa.enroll acts on the session user only. A person with a verified factor needs aal2 to add another, checked by this action only (docs/mfa.md, gate B1)", abuse: "consent check first, at most three verified factors, abandoned attempts of the person are removed, label of 32 characters" },
  confirmEnrollmentAction: { file: "two-factor.ts", session: SIGNED_IN, ids: [], ownership: "auth.mfa.challengeAndVerify acts on the session user, factorId is a UUID and an unverified factor of that user (never taken on trust, two-factor.test.ts)", abuse: "six digits only, fixed answers, Supabase limits the tries of a code" },
  removeFactorAction: { file: "two-factor.ts", session: SIGNED_IN, ids: [], ownership: "auth.mfa.unenroll acts on the session user, factorId is a UUID and a factor of that user (never taken on trust, two-factor.test.ts). A verified factor needs aal2, coach and admin keep one", abuse: "consent check first, fixed answers" },
  signOutEverywhereAction: { file: "sign-out-everywhere.ts", session: SIGNED_IN, ids: [], ownership: "auth.signOut global, session user only", abuse: "none needed" },
  startWorkoutAction: { file: "workouts.ts", session: SIGNED_IN, ids: [], ownership: "RLS, user_id is the session user", abuse: `an open workout is resumed, never doubled, ${RATE}` },
  startPlannedWorkoutAction: { file: "workouts.ts", session: SIGNED_IN, ids: ["workoutId", "programId"], ownership: "RLS reads the own plan, user_id is the session user", abuse: `an open workout is resumed, never doubled, ${RATE}` },
  addSetAction: { file: "workouts.ts", session: SIGNED_IN, ids: ["workoutLogId", "exerciseId", "barId", "workoutExerciseId"], ownership: "RLS lets a person log sets only in the own workout", abuse: `${CAPS}, ${RATE}` },
  deleteSetAction: { file: "workouts.ts", session: SIGNED_IN, ids: ["setId", "workoutLogId"], ownership: "RLS, and the set must belong to the own workout", abuse: "only deletes the own row" },
  finishWorkoutAction: { file: "workouts.ts", session: SIGNED_IN, ids: ["workoutLogId"], ownership: FN, abuse: `atomic function, ${RATE}` },
  discardWorkoutAction: { file: "workouts.ts", session: SIGNED_IN, ids: ["workoutLogId"], ownership: "RLS and the user_id filter", abuse: "only deletes the own row" },
};

export type RouteEntry = {
  /** The file of the handler, under apps/web/src/app */
  file: string;
  methods: string[];
  access: "public" | "session";
  /** Is it listed in the exclusions of the proxy matcher */
  skipsProxy: boolean;
  /** What stops a request from another site, and what protects the data */
  protection: string;
};

export const ROUTES: RouteEntry[] = [
  { file: "api/csp-report/route.ts", methods: ["POST"], access: "public", skipsProxy: true, protection: "reads no data and keeps nothing: 120 requests per minute per instance (429 before the body is read, issue 100), body cut at 8 KB, only known fields are logged, 30 log lines per minute" },
  { file: "auth/callback/route.ts", methods: ["GET"], access: "public", skipsProxy: true, protection: "one time code bound to the verifier cookie of the browser, the next path must stay on this site (safeRedirectPath), no store" },
  { file: "[locale]/app/account/export/route.ts", methods: ["POST"], access: "session", skipsProxy: false, protection: "Origin must match the host, form content type only, 4 KB body, getUser, current password proof, 3 per hour in the database, user_id of the file checked" },
  { file: "[locale]/manifest.webmanifest/route.ts", methods: ["GET"], access: "public", skipsProxy: true, protection: "static public text, no session and no cookies" },
];

/** Files that Next.js serves as a route without a route.ts */
export const METADATA_ROUTES = ["manifest.ts"];
