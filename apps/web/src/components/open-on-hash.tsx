"use client";

import { useEffect } from "react";
import { openHashTarget } from "@/lib/disclosure";

/** Draws nothing. It opens the closed `details` that the address or a link points at, now and whenever the hash changes */
export function OpenOnHash() {
  useEffect(() => {
    const open = () => {
      if (openHashTarget(window.location.hash, (id) => document.getElementById(id))) document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
