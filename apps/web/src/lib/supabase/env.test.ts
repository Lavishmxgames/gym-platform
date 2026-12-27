import { afterEach, describe, expect, it, vi } from "vitest";
import { supabaseEnv } from "./env";

describe("supabaseEnv transport", () => {
  afterEach(() => vi.unstubAllEnvs());

  const read = (url: string) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
    return supabaseEnv();
  };

  it.each(["https://example.supabase.co", "http://localhost:54321", "http://127.0.0.1:54321", "http://[::1]:54321"])("accepts %s", (url) => {
    expect(read(url).url).toBe(url);
  });

  it.each(["http://example.supabase.co", "http://localhost.example.com", "http://192.168.1.5:54321", "ws://example.supabase.co", "not a url"])("refuses %s", (url) => {
    expect(() => read(url)).toThrow(/https/);
  });
});
