import {readdir} from "node:fs/promises";
import {extname, join} from "node:path";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

export function typeFor(path) {
  return types[extname(path)] || "application/octet-stream";
}

export async function discoverAssets(dir = "public/assets", prefix = "/assets") {
  const entries = await readdir(dir, {withFileTypes: true});
  const assets = {};
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const route = prefix + "/" + entry.name;
    const file = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(assets, await discoverAssets(file, route));
    if (entry.isFile()) assets[route] = file;
  }
  return assets;
}

export const browserModules = ["app", "admin", "visitor", "desk", "qr", "exhibitor"];
