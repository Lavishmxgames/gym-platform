export declare const SUPABASE_CA_FILE: string;
export declare function supabaseTls(): { ca: string; rejectUnauthorized: true };
export declare function drizzleCredentials(
  text: string,
): { url: string } | { host: string; port: number; user: string; password: string; database: string; ssl: { ca: string; rejectUnauthorized: true } };
