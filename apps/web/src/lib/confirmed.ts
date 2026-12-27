/** The server guard of `ConfirmAction`: exactly one `confirm` field with the value `yes`. Anything else is not a confirmation */
export function isConfirmed(formData: FormData): boolean {
  const values = formData.getAll("confirm");
  return values.length === 1 && values[0] === "yes";
}
