import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createWorker } from "../src/worker.js";
import { browserModules, discoverAssets, typeFor } from "../scripts/assets.mjs";
import { createMailer } from "../scripts/mailer.mjs";
import { createDatabase } from "../scripts/sqlite.mjs";
import { createTursoDatabase } from "../scripts/turso.mjs";

const rootDir = process.cwd();
let runtimePromise;

async function initRuntime() {
  const migrationsDir = join(rootDir, "drizzle");
  const DB = process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN
    ? await createTursoDatabase(process.env.TURSO_DATABASE_URL, process.env.TURSO_AUTH_TOKEN, migrationsDir)
    : await createDatabase(join(tmpdir(), "eventflow.sqlite"), migrationsDir);

  const env = {
    DB,
    EVENTFLOW_OWNER_EMAIL: process.env.EVENTFLOW_OWNER_EMAIL || "",
    EVENTFLOW_OWNER_PASSWORD: process.env.EVENTFLOW_OWNER_PASSWORD || "",
    EVENTFLOW_OWNER_NAME: process.env.EVENTFLOW_OWNER_NAME || "Expo Organizer",
    SMTP_HOST: process.env.SMTP_HOST || "",
    SMTP_PORT: process.env.SMTP_PORT || "",
    SMTP_SECURE: process.env.SMTP_SECURE || "",
    SMTP_USER: process.env.SMTP_USER || "",
    SMTP_PASS: process.env.SMTP_PASS || "",
    RESEND_API_KEY: process.env.RESEND_API_KEY || "",
    EMAIL_FROM: process.env.EMAIL_FROM || "",
    EMAIL_REPLY_TO: process.env.EMAIL_REPLY_TO || "",
    WHATSAPP_TOKEN: process.env.WHATSAPP_TOKEN || "",
    WHATSAPP_PHONE_ID: process.env.WHATSAPP_PHONE_ID || "",
    WHATSAPP_TEMPLATE: process.env.WHATSAPP_TEMPLATE || "",
    WHATSAPP_TEMPLATE_LANGUAGE: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en",
    WHATSAPP_API_VERSION: process.env.WHATSAPP_API_VERSION || "v23.0",
    WAMOSY_API_KEY: process.env.WAMOSY_API_KEY || "",
    WAMOSY_TEMPLATE_ID: process.env.WAMOSY_TEMPLATE_ID || "76",
    WHATSAPP_DELAY_MS: process.env.WHATSAPP_DELAY_MS || "5000",
    AWS_REGION: process.env.AWS_REGION || "",
    AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID || "",
    AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY || "",
    AWS_S3_BUCKET: process.env.AWS_S3_BUCKET || "",
  };
  env.MAILER = createMailer(env);

  const assets = await discoverAssets(join(rootDir, "public/assets"));
  assets["/index.html"] = join(rootDir, "src/app.html");
  for (const mod of browserModules) {
    for (const ext of ["js", "css"]) {
      assets[`/assets/${mod}.${ext}`] = join(rootDir, `src/${mod}.${ext}`);
    }
  }

  const cache = new Map();
  const worker = createWorker(async (pathname) => {
    if (!Object.hasOwn(assets, pathname)) return null;
    if (cache.has(pathname)) return cache.get(pathname);
    try {
      const entry = { type: typeFor(pathname), body: await readFile(assets[pathname]) };
      cache.set(pathname, entry);
      return entry;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return null;
    }
  });

  return { worker, env };
}

function getRuntime() {
  if (!runtimePromise) {
    runtimePromise = initRuntime().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
}

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req, res) {
  try {
    const { worker, env } = await getRuntime();
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (key.toLowerCase().startsWith("oai-authenticated-user-")) continue;
      if (Array.isArray(value)) headers.set(key, value.join(", "));
      else if (value !== undefined) headers.set(key, String(value));
    }
    const proto = headers.get("x-forwarded-proto") || "https";
    const host = headers.get("x-forwarded-host") || headers.get("host") || "localhost";
    const url = `${proto}://${host}${req.url || "/"}`;

    const init = { method: req.method, headers };
    if (!["GET", "HEAD"].includes(req.method)) {
      init.body = Readable.toWeb(req);
      init.duplex = "half";
    }

    const pending = [];
    const ctx = {
      waitUntil(promise) {
        pending.push(
          Promise.resolve(promise).catch((error) => console.error("Background task failed:", error?.message || error)),
        );
      },
    };

    const response = await worker.fetch(new Request(url, init), env, ctx);
    const outHeaders = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie?.() || [];
    if (cookies.length) outHeaders["set-cookie"] = cookies;

    // On Vercel serverless, wait for background email/WhatsApp/S3 tasks (including 5s staggered sends) before ending
    const bodyBuf = response.body ? Buffer.from(await response.arrayBuffer()) : null;
    if (pending.length) {
      await Promise.race([
        Promise.allSettled(pending),
        new Promise((resolve) => setTimeout(resolve, 25_000)),
      ]);
    }

    res.writeHead(response.status, outHeaders);
    if (bodyBuf) res.end(bodyBuf);
    else res.end();
  } catch (error) {
    console.error("EventFlow Vercel handler failed:", error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "EventFlow encountered a server error." }));
  }
}
