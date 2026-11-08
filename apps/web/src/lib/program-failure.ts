/** What a failed write of a program means for the person. Shared by the actions that call `create_program`. */
export type ProgramFailure = "limit_reached" | "value_out_of_range" | "save_failed" | "unavailable";

/**
 * A network failure often comes with an empty code, and a 5xx code means the service is down. The code 23514 is a
 * check violation and has two causes: a cap of the database (the message starts with "limit_reached:") and a value
 * outside its range (a plain CHECK violation). The person must be told which one, to remove something or to fix a number.
 */
export function programFailure(error: { code?: string | undefined; message?: string | undefined }): ProgramFailure {
  if (!error.code || error.code.startsWith("5")) return "unavailable";
  if (error.code !== "23514") return "save_failed";
  return typeof error.message === "string" && error.message.startsWith("limit_reached:") ? "limit_reached" : "value_out_of_range";
}
