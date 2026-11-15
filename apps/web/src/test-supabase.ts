// A small Supabase client for the tests of the nutrition screens and actions. It records every call in order, and answers each query with
// the result registered for `table.operation` (the operation is the first of select, insert, update, delete that was called). Fictitious data only.

export type Result = { data?: unknown; error?: { code?: string; message?: string } | null };
export type Call = { table: string; method: string; args: unknown[] };

export function makeSupabase(results: Record<string, Result | Result[]>, user: { id: string } | null = { id: "11111111-1111-4111-8111-111111111111" }) {
  const calls: Call[] = [];
  const queues = new Map<string, Result[]>(Object.entries(results).map(([key, value]) => [key, Array.isArray(value) ? [...value] : [value]]));
  const client = {
    auth: { getUser: async () => ({ data: { user }, error: user ? null : { message: "no session" } }) },
    from(table: string) {
      let operation = "";
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "insert", "update", "delete", "eq", "ilike", "in", "order", "limit", "maybeSingle"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ table, method, args });
          if (operation === "" && ["select", "insert", "update", "delete"].includes(method)) operation = method;
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) => {
        const queue = queues.get(`${table}.${operation}`);
        const next = queue && queue.length > 1 ? queue.shift() : queue?.[0];
        return resolve({ data: null, error: null, ...(next ?? {}) });
      };
      return builder;
    },
  };
  return { client, calls, on: (table: string, method: string) => calls.filter((call) => call.table === table && call.method === method) };
}
