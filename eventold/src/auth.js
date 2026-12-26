const encoder = new TextEncoder();
const SESSION_COOKIE = "ef_session";
const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days
const PBKDF2_ITERATIONS = 100_000;

const hex = bytes => [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");

function fromHex(str) {
  if (!str || str.length % 2 !== 0 || !/^[a-f0-9]+$/i.test(str)) return null;
  const out = new Uint8Array(str.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(str.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function json(data, status = 200, extraHeaders = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });
}

export async function hashCode(code) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(code))));
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  ));
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${hex(salt)}$${hex(derived)}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || !salt || !expected) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    expected.length * 8,
  ));
  return equalBytes(derived, expected);
}

function parseCookies(request) {
  const header = request.headers.get("cookie") || "";
  const map = new Map();
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, val);
  }
  return map;
}

function sessionCookieHeader(request, token, maxAge = SESSION_MAX_AGE) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function headerIdentity(request) {
  const id = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email")?.trim().toLowerCase();
  let name = request.headers.get("oai-authenticated-user-full-name");
  if (!id || !email) return null;
  if (name && request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
    try { name = decodeURIComponent(name); } catch { name = undefined; }
  }
  return { id, email, name: name || email.split("@")[0], source: "header" };
}

async function sessionIdentity(request, env) {
  const token = parseCookies(request).get(SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = await hashCode(token);
  const now = new Date().toISOString();
  const row = await env.DB.prepare(`
    SELECT u.id, u.email, u.name, u.role
    FROM eventflow_sessions s
    JOIN eventflow_users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).bind(tokenHash, now).first();
  if (!row) return null;
  return { id: row.id, email: row.email, name: row.name, userRole: row.role, source: "session", tokenHash };
}

async function resolveIdentity(request, env) {
  return (await sessionIdentity(request, env)) || headerIdentity(request);
}

async function actorFromIdentity(user, env) {
  if (!user) return null;
  const ownerEmail = env.EVENTFLOW_OWNER_EMAIL?.trim().toLowerCase();
  if (user.userRole === "owner" || (ownerEmail && ownerEmail === user.email)) {
    return { id: user.id, email: user.email, name: user.name, role: "owner", events: [], localAuth: user.source === "session" };
  }
  const staff = await env.DB.prepare(
    "SELECT id, name, role, events FROM eventflow_staff WHERE user_id = ? AND active = 1",
  ).bind(user.id).first();
  return staff ? {
    id: user.id,
    staffId: staff.id,
    name: staff.name,
    email: user.email,
    role: staff.role,
    events: JSON.parse(staff.events),
    localAuth: user.source === "session",
  } : null;
}

export async function getActor(request, env) {
  const user = await resolveIdentity(request, env);
  return actorFromIdentity(user, env);
}

async function createSession(db, userId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await hashCode(token);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000).toISOString();
  await db.batch([
    db.prepare("DELETE FROM eventflow_sessions WHERE expires_at <= ?").bind(now),
    db.prepare("INSERT INTO eventflow_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .bind(tokenHash, userId, expiresAt, now),
  ]);
  return token;
}

async function ensureBootstrapOwner(db, env) {
  const email = env.EVENTFLOW_OWNER_EMAIL?.trim().toLowerCase();
  const password = env.EVENTFLOW_OWNER_PASSWORD?.trim();
  if (!email || !password) return null;
  const existing = await db.prepare("SELECT * FROM eventflow_users WHERE email = ?").bind(email).first();
  if (existing) return existing;
  const now = new Date().toISOString();
  const user = {
    id: crypto.randomUUID(),
    email,
    name: env.EVENTFLOW_OWNER_NAME?.trim() || "Expo Organizer",
    password_hash: await hashPassword(password),
    role: "owner",
    created_at: now,
    updated_at: now,
  };
  await db.prepare(`
    INSERT OR IGNORE INTO eventflow_users (id, email, name, password_hash, role, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'owner', ?, ?)
  `).bind(user.id, user.email, user.name, user.password_hash, now, now).run();
  return db.prepare("SELECT * FROM eventflow_users WHERE email = ?").bind(email).first();
}

async function checkLoginLimit(db, request, email) {
  const ip = request.headers.get("cf-connecting-ip")
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "local";
  const scope = await hashCode(`login:${ip}:${email}`);
  const window = Math.floor(Date.now() / 600_000);
  const row = await db.prepare("SELECT count FROM request_quota WHERE scope = ? AND window = ?")
    .bind(scope, window).first();
  return { limited: (row?.count || 0) >= 12, scope, window };
}

async function recordFailedLogin(db, scope, window) {
  await db.prepare(`
    INSERT INTO request_quota (scope, window, count) VALUES (?, ?, 1)
    ON CONFLICT (scope, window) DO UPDATE SET count = count + 1
  `).bind(scope, window).run();
}

function staffRecord(row, eventSlugs = new Map()) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    events: JSON.parse(row.events).map(id => eventSlugs.get(id) || id),
    createdAt: row.created_at,
    active: Boolean(row.active),
    claimed: Boolean(row.user_id),
  };
}

export async function handleAuth(request, env, actor, pathname) {
  const method = request.method;

  if (pathname === "/api/session" && method === "GET") {
    const user = await resolveIdentity(request, env);
    return json({ actor, authenticated: Boolean(user), authMode: "local" });
  }

  if (pathname === "/api/login" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!email || !password || email.length > 254 || password.length > 200) {
      return json({ error: "Enter your email address and password." }, 400);
    }

    const limit = await checkLoginLimit(env.DB, request, email);
    if (limit.limited) {
      return json({ error: "Too many sign-in attempts. Wait a few minutes and try again." }, 429);
    }

    if (email === env.EVENTFLOW_OWNER_EMAIL?.trim().toLowerCase()) {
      await ensureBootstrapOwner(env.DB, env);
    }

    const user = await env.DB.prepare("SELECT * FROM eventflow_users WHERE email = ?").bind(email).first();
    const valid = user ? await verifyPassword(password, user.password_hash) : false;
    if (!user || !valid) {
      await recordFailedLogin(env.DB, limit.scope, limit.window);
      return json({ error: "Invalid email address or password." }, 401);
    }

    const resolvedActor = await actorFromIdentity(
      { id: user.id, email: user.email, name: user.name, userRole: user.role, source: "session" },
      env,
    );
    if (!resolvedActor) {
      return json({ error: "This account does not have active EventFlow access." }, 403);
    }

    const token = await createSession(env.DB, user.id);
    return json(
      { actor: resolvedActor },
      200,
      { "Set-Cookie": sessionCookieHeader(request, token) },
    );
  }

  if (pathname === "/api/logout" && method === "POST") {
    const token = parseCookies(request).get(SESSION_COOKIE);
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      await env.DB.prepare("DELETE FROM eventflow_sessions WHERE token_hash = ?")
        .bind(await hashCode(token)).run();
    }
    return json(
      { ok: true, url: "/" },
      200,
      { "Set-Cookie": sessionCookieHeader(request, "", 0) },
    );
  }

  if (pathname === "/api/password" && method === "POST") {
    const identity = await sessionIdentity(request, env);
    if (!identity || !actor) return json({ error: "Sign in to change your password." }, 401);
    const body = await request.json().catch(() => ({}));
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
    if (newPassword.length < 8 || newPassword.length > 128) {
      return json({ error: "Choose a new password with at least 8 characters." }, 400);
    }
    const user = await env.DB.prepare("SELECT * FROM eventflow_users WHERE id = ?").bind(identity.id).first();
    if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
      return json({ error: "Your current password is incorrect." }, 400);
    }
    const nextHash = await hashPassword(newPassword);
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE eventflow_users SET password_hash = ?, updated_at = ? WHERE id = ?")
        .bind(nextHash, now, user.id),
      env.DB.prepare("DELETE FROM eventflow_sessions WHERE user_id = ? AND token_hash != ?")
        .bind(user.id, identity.tokenHash),
    ]);
    return json({ ok: true });
  }

  if (pathname === "/api/join" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    if (!/^[a-f0-9]{48}$/.test(code)) return json({ error: "This invitation is invalid." }, 400);
    if (actor) return json({ error: "This account already has access to EventFlow." }, 409);

    const existingUser = await resolveIdentity(request, env);
    const inviteHash = await hashCode(code);
    const now = new Date().toISOString();

    if (existingUser) {
      let result;
      try {
        result = await env.DB.prepare(
          "UPDATE eventflow_staff SET user_id = ?, invite_hash = NULL, claimed_at = ? WHERE invite_hash = ? AND invite_expires_at > ? AND active = 1 AND user_id IS NULL",
        ).bind(existingUser.id, now, inviteHash, now).run();
      } catch (error) {
        if (/unique/i.test(String(error))) return json({ error: "This account already has an EventFlow staff assignment." }, 409);
        throw error;
      }
      if (!result.meta.changes) return json({ error: "This invitation is invalid, expired, or has already been used." }, 400);
      return json({ actor: await getActor(request, env) });
    }

    // Create a local staff account directly while claiming the invitation
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return json({ error: "Enter a valid email address for your staff account." }, 400);
    }
    if (password.length < 8 || password.length > 128) {
      return json({ error: "Choose a password with at least 8 characters." }, 400);
    }

    const invite = await env.DB.prepare(
      "SELECT id, name FROM eventflow_staff WHERE invite_hash = ? AND invite_expires_at > ? AND active = 1 AND user_id IS NULL",
    ).bind(inviteHash, now).first();
    if (!invite) {
      return json({ error: "This invitation is invalid, expired, or has already been used." }, 400);
    }

    const userId = crypto.randomUUID();
    const passHash = await hashPassword(password);
    try {
      const results = await env.DB.batch([
        env.DB.prepare(`
          INSERT INTO eventflow_users (id, email, name, password_hash, role, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'staff', ?, ?)
        `).bind(userId, email, invite.name, passHash, now, now),
        env.DB.prepare(
          "UPDATE eventflow_staff SET user_id = ?, invite_hash = NULL, claimed_at = ? WHERE id = ? AND invite_hash = ? AND invite_expires_at > ? AND active = 1 AND user_id IS NULL",
        ).bind(userId, now, invite.id, inviteHash, now),
      ]);
      if (!results[1]?.meta?.changes) {
        await env.DB.prepare("DELETE FROM eventflow_users WHERE id = ?").bind(userId).run();
        return json({ error: "This invitation has already been used." }, 400);
      }
    } catch (error) {
      if (/unique/i.test(String(error))) {
        return json({ error: "An account with this email already exists. Sign in first or use a different email." }, 409);
      }
      throw error;
    }

    const token = await createSession(env.DB, userId);
    const nextActor = await actorFromIdentity(
      { id: userId, email, name: invite.name, userRole: "staff", source: "session" },
      env,
    );
    return json(
      { actor: nextActor },
      200,
      { "Set-Cookie": sessionCookieHeader(request, token) },
    );
  }

  if (!pathname.startsWith("/api/staff")) return null;
  if (actor?.role !== "owner") return json({ error: "Only the platform owner can manage staff." }, 403);

  if (pathname === "/api/staff" && method === "GET") {
    const [staff, events] = await env.DB.batch([
      env.DB.prepare("SELECT * FROM eventflow_staff ORDER BY created_at DESC LIMIT 500"),
      env.DB.prepare("SELECT id, slug FROM events"),
    ]);
    const eventSlugs = new Map(events.results.map(event => [event.id, event.slug]));
    return json({ staff: staff.results.map(row => staffRecord(row, eventSlugs)) });
  }

  if (pathname === "/api/staff" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const role = body?.role;
    const events = Array.isArray(body?.events) ? [...new Set(body.events)] : [];
    const validEvents = events.length >= 1 && events.length <= 50 && events.every(
      slug => typeof slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 80,
    );
    if (!name || name.length > 120 || !["event_admin", "desk"].includes(role) || !validEvents) {
      return json({ error: "Enter a staff name, a role and at least one valid event." }, 400);
    }
    const currentEvents = await env.DB.prepare(
      "SELECT id, slug FROM events WHERE slug IN (" + events.map(() => "?").join(",") + ")",
    ).bind(...events).all();
    if (currentEvents.results.length !== events.length) return json({ error: "One or more assigned events no longer exist." }, 400);
    const code = hex(crypto.getRandomValues(new Uint8Array(24)));
    const staff = {
      id: crypto.randomUUID(),
      name,
      role,
      events: JSON.stringify(currentEvents.results.map(event => event.id)),
      active: 1,
      created_at: new Date().toISOString(),
    };
    const expires = new Date(Date.now() + 7 * 86400000).toISOString();
    await env.DB.prepare(
      "INSERT INTO eventflow_staff (id, name, role, events, invite_hash, invite_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(staff.id, name, role, staff.events, await hashCode(code), expires, staff.created_at).run();
    const eventSlugs = new Map(currentEvents.results.map(event => [event.id, event.slug]));
    return json({ staff: staffRecord(staff, eventSlugs), code, expiresAt: expires }, 201);
  }

  const staffId = pathname.match(/^\/api\/staff\/([a-f0-9-]{36})$/)?.[1];
  if (staffId && method === "DELETE") {
    const existing = await env.DB.prepare("SELECT user_id FROM eventflow_staff WHERE id = ? AND active = 1")
      .bind(staffId).first();
    if (!existing) return json({ error: "Staff access was not found." }, 404);
    const statements = [
      env.DB.prepare(
        "UPDATE eventflow_staff SET active = 0, invite_hash = NULL, user_id = NULL, revoked_at = ? WHERE id = ? AND active = 1",
      ).bind(new Date().toISOString(), staffId),
    ];
    if (existing.user_id) {
      statements.push(env.DB.prepare("DELETE FROM eventflow_sessions WHERE user_id = ?").bind(existing.user_id));
    }
    await env.DB.batch(statements);
    return json({ ok: true });
  }

  return json({ error: "Staff endpoint not found." }, 404);
}
