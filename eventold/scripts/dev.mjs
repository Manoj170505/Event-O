import {createServer} from "node:http";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {Readable} from "node:stream";
import {createWorker} from "../src/worker.js";
import {browserModules, discoverAssets, typeFor} from "./assets.mjs";
import {createMailer} from "./mailer.mjs";
import {createAppDatabase} from "./database.mjs";

if (existsSync(".env")) process.loadEnvFile(".env");

const { DB, backend } = await createAppDatabase({
  env: process.env,
  sqlitePath: ".local/eventflow.sqlite",
});
const env = {
  DB,
  EVENTFLOW_OWNER_EMAIL: process.env.EVENTFLOW_OWNER_EMAIL || "organizer@eventflow.test",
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
const assets = await discoverAssets();
assets["/index.html"] = "src/app.html";
for (const module of browserModules) {
  for (const extension of ["js", "css"]) assets["/assets/" + module + "." + extension] = "src/" + module + "." + extension;
}
const worker = createWorker(async pathname => {
  if (!Object.hasOwn(assets, pathname)) return null;
  try { return {type: typeFor(pathname), body: await readFile(assets[pathname])}; }
  catch (error) { if (error.code !== "ENOENT") throw error; return null; }
});
const flags = process.argv.slice(2);
const value = (flag, fallback) => flags.includes(flag) ? flags[flags.indexOf(flag) + 1] : fallback;
const port = Number(value("--port", process.env.PORT || "4173"));
const host = value("--host", process.env.HOST || "127.0.0.1");

createServer(async (req, res) => {
  try {
    const headers = new Headers(req.headers);
    for (const key of [...headers.keys()]) if (key.startsWith("oai-authenticated-user-")) headers.delete(key);
    if (!headers.has("x-forwarded-for") && req.socket?.remoteAddress) {
      headers.set("x-forwarded-for", req.socket.remoteAddress);
    }
    const protocol = headers.get("x-forwarded-proto") === "https" || headers.get("origin")?.startsWith("https:") ? "https" : "http";
    const options = {method: req.method, headers};
    if (!["GET", "HEAD"].includes(req.method)) Object.assign(options, {body: Readable.toWeb(req), duplex: "half"});
    const ctx = {
      waitUntil(promise) {
        Promise.resolve(promise).catch(error => console.error("EventFlow background task failed:", error?.message || error));
      }
    };
    const response = await worker.fetch(new Request(protocol + "://" + req.headers.host + req.url, options), env, ctx);
    const outHeaders = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie?.() || [];
    if (cookies.length) outHeaders["set-cookie"] = cookies;
    res.writeHead(response.status, outHeaders);
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch (error) {
    console.error(error);
    res.writeHead(500).end("EventFlow preview failed");
  }
}).listen(port, host, () => console.log("EventFlow preview listening on " + host + ":" + port + " (" + backend + ")"));
