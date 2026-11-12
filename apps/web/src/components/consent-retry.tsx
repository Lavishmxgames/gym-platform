"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { Button } from "@/components/ui/button";

/** Reads the page again from the server. It is the whole retry of the state that could not be read, nothing is kept or sent */
export function ConsentRetry({ label }: { label: string }) {
  const router = useRouter();
  return (
    <Button type="button" onClick={() => startTransition(() => router.refresh())} className="self-start max-sm:w-full">
      {label}
    </Button>
  );
}
