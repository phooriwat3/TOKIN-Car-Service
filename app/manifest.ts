import type { MetadataRoute } from "next";
import { brandColors } from "@/lib/brand-colors";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "TOKIN Transport",
    short_name: "TOKIN Transport",
    description: "Vehicle and OT transportation request portal",
    start_url: "/request",
    scope: "/",
    display: "standalone",
    background_color: brandColors.white,
    theme_color: brandColors.deepOrange,
    icons: [
      { src: "/transport-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/transport-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
