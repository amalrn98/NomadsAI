import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/chat", "/memories", "/digest"].map((path) => ({ url: path, lastModified: new Date() }));
}
