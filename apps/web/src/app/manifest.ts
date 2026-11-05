import type { MetadataRoute } from "next";
import { defaultManifest } from "@/lib/pwa";

/** Manifest for the default language at /manifest.webmanifest. Each language also has its own, see the locale folder */
export default function manifest(): MetadataRoute.Manifest {
  return defaultManifest();
}
