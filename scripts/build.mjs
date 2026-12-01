import {copyFile, mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {build} from "esbuild";
import {browserModules, discoverAssets, typeFor} from "./assets.mjs";

const assets = await discoverAssets();
assets["/index.html"] = "src/app.html";
for (const module of browserModules) {
  for (const extension of ["js", "css"]) {
    assets["/assets/" + module + "." + extension] = "src/" + module + "." + extension;
  }
}
const payload = {};
for (const [route, file] of Object.entries(assets)) {
  payload[route] = [typeFor(file), (await readFile(file)).toString("base64")];
}

await mkdir("dist/server", {recursive: true});
await mkdir("dist/.openai", {recursive: true});
const manifest = JSON.parse(await readFile(".openai/hosting.json", "utf8"));
await copyFile(".openai/hosting.json", "dist/.openai/hosting.json");
const migrationFiles = (await readdir("drizzle")).filter(file => file.endsWith(".sql")).sort();
await writeFile("dist/server/wrangler.json", JSON.stringify({
  name: "eventflow",
  main: "index.js",
  compatibility_date: "2026-01-01",
  d1_databases: [{
    binding: manifest.d1,
    database_name: "eventflow",
    database_id: "00000000-0000-0000-0000-000000000000",
    migrations_dir: "../../drizzle"
  }]
}, null, 2));

await build({
  stdin: {
    sourcefile: "worker-entry.js",
    resolveDir: process.cwd(),
    contents: `
      import {createWorker} from "./src/worker.js";
      const assets = ${JSON.stringify(payload)};
      export default createWorker(path => {
        const entry = Object.hasOwn(assets, path) ? assets[path] : null;
        if (!entry) return null;
        return {type: entry[0], body: Uint8Array.from(atob(entry[1]), character => character.charCodeAt(0))};
      });
    `
  },
  outfile: "dist/server/index.js",
  target: "es2022",
  platform: "browser",
  format: "esm",
  bundle: true,
  minify: true,
  legalComments: "none"
});
console.log("Built EventFlow with " + Object.keys(payload).length + " assets and " + migrationFiles.length + " migrations.");
