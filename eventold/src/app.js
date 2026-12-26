const root = document.querySelector("#app");
const seedEvent = "/register/genz-agri-expo-2027";

function gate(title, message, controls = "") {
  root.innerHTML = `
    <main class="ef-gate">
      <section class="ef-gate-main">
        <a class="ef-gate-wordmark" href="/"><img src="/assets/eventflow.svg" alt="">EventFlow</a>
        <div class="ef-gate-content"><h1>${title}</h1><p>${message}</p>${controls}</div>
        <div class="ef-gate-foot"><a href="${seedEvent}">Erode GenZ Agri Expo visitor registration</a></div>
      </section>
      <aside class="ef-gate-art">
        <img src="/assets/expo-logo.webp" alt="Erode GenZ Agri Expo 2027">
        <h2>Growing a better tomorrow.</h2>
        <p>31 Dec 2026 – 3 Jan 2027 · Texvalley, Erode</p>
      </aside>
    </main>`;
}

function renderLoginGate() {
  gate(
    "Welcome to EventFlow",
    "Sign in to manage events, registrations, visitor passes, or run an event check-in desk.",
    `<form class="ef-auth-form" id="ef-login-form">
      <label class="ef-auth-field">
        <span>Email address</span>
        <input type="email" name="email" autocomplete="username" required placeholder="organizer@example.com">
      </label>
      <label class="ef-auth-field">
        <span>Password</span>
        <input type="password" name="password" autocomplete="current-password" required placeholder="Enter your password">
      </label>
      <p class="ef-auth-error" id="ef-auth-error" role="alert"></p>
      <button class="ef-gate-button" type="submit">Sign in</button>
    </form>`,
  );

  const form = document.querySelector("#ef-login-form");
  const errorBox = document.querySelector("#ef-auth-error");
  const button = form.querySelector("button[type=submit]");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    errorBox.textContent = "";
    button.disabled = true;
    button.textContent = "Signing in…";
    try {
      const data = new FormData(form);
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") || "").trim(),
          password: String(data.get("password") || ""),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        errorBox.textContent = body.error || "Sign in failed. Check your email and password.";
        return;
      }
      location.reload();
    } catch {
      errorBox.textContent = "Unable to connect. Try again in a moment.";
    } finally {
      button.disabled = false;
      button.textContent = "Sign in";
    }
  });
}

function renderJoinGate(authenticated) {
  const code = new URLSearchParams(location.search).get("code") || "";
  if (authenticated) {
    gate("Accept invitation", "Accept your staff assignment to access the events shared with you.", '<button class="ef-gate-button" id="ef-accept">Accept invitation</button>');
    document.querySelector("#ef-accept").addEventListener("click", async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const response = await fetch("/api/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        });
        if (response.ok) return location.replace("/");
        const body = await response.json().catch(() => ({}));
        root.querySelector(".ef-gate-content p").textContent = body.error || "The invitation could not be accepted.";
      } catch {
        root.querySelector(".ef-gate-content p").textContent = "Unable to connect. Try again in a moment.";
      } finally {
        button.disabled = false;
      }
    });
    return;
  }

  gate(
    "Join your event team",
    "Create your EventFlow staff login to accept this invitation.",
    `<form class="ef-auth-form" id="ef-join-form">
      <label class="ef-auth-field">
        <span>Email address</span>
        <input type="email" name="email" autocomplete="username" required placeholder="staff@example.com">
      </label>
      <label class="ef-auth-field">
        <span>Create password</span>
        <input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="128" required placeholder="At least 8 characters">
      </label>
      <p class="ef-auth-error" id="ef-join-error" role="alert"></p>
      <button class="ef-gate-button" type="submit">Create account &amp; join</button>
    </form>`,
  );

  const form = document.querySelector("#ef-join-form");
  const errorBox = document.querySelector("#ef-join-error");
  const button = form.querySelector("button[type=submit]");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    errorBox.textContent = "";
    button.disabled = true;
    button.textContent = "Accepting invitation…";
    try {
      const data = new FormData(form);
      const response = await fetch("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          email: String(data.get("email") || "").trim(),
          password: String(data.get("password") || ""),
        }),
      });
      if (response.ok) return location.replace("/");
      const body = await response.json().catch(() => ({}));
      errorBox.textContent = body.error || "The invitation could not be accepted.";
    } catch {
      errorBox.textContent = "Unable to connect. Try again in a moment.";
    } finally {
      button.disabled = false;
      button.textContent = "Create account & join";
    }
  });
}

async function start() {
  const [, route, key] = location.pathname.split("/");
  if (route === 'exhibit' || route === 'exhibitor') {
    const { renderExhibitor } = await import('/assets/exhibitor.js');
    return renderExhibitor(root, route === 'exhibit' ? decodeURIComponent(key || '') : null, route === 'exhibitor' && key === 'setup');
  }
  if (route === "register" || route === "pass") {
    if (!key) return gate("Page unavailable", "Open the complete registration or pass link provided by your event organizer.");
    const { renderVisitor } = await import("/assets/visitor.js");
    return renderVisitor(root, route === "register" ? decodeURIComponent(key) : null, route === "pass" ? decodeURIComponent(key) : null);
  }
  if (route && route !== "desk" && route !== "join") {
    return gate("Page unavailable", "Check your link or open the event registration page below.");
  }
  const result = await fetch("/api/session", { cache: "no-store" });
  if (!result.ok) throw new Error("Unable to read session");
  const { actor, authenticated } = await result.json();

  if (route === "join") {
    if (actor) {
      gate("You have access", "This account already has an EventFlow role.", '<a class="ef-gate-button" href="/">Open EventFlow</a>');
      return;
    }
    return renderJoinGate(authenticated);
  }

  if (!actor) {
    if (authenticated) {
      gate("Team access required", "Your account needs an EventFlow invitation from the organizer.", '<button type="button" class="ef-gate-button" id="ef-switch">Sign out</button>');
      document.querySelector("#ef-switch").addEventListener("click", async () => {
        await fetch("/api/logout", { method: "POST" }).catch(() => {});
        location.replace("/");
      });
      return;
    }
    return renderLoginGate();
  }
  if (route === "desk") {
    const { renderDesk } = await import("/assets/desk.js");
    return renderDesk(root, decodeURIComponent(key || ""), actor);
  }
  if (actor.role === "desk") {
    const events = await fetch("/api/events").then(res => res.json());
    const assigned = events.events || [];
    if (assigned.length === 1) return location.replace("/desk/" + encodeURIComponent(assigned[0].slug));
    gate("Choose an event", "Open an assigned event to verify visitor passes.");
    const content = root.querySelector(".ef-gate-content");
    for (const event of assigned) {
      const link = document.createElement("a");
      link.className = "ef-gate-button";
      link.href = "/desk/" + encodeURIComponent(event.slug);
      link.textContent = event.name;
      content.append(link);
    }
    return;
  }
  const { renderAdmin } = await import("/assets/admin.js");
  return renderAdmin(root, actor);
}

start().catch(error => {
  console.error(error);
  gate("EventFlow is unavailable", "Refresh the page in a moment to reconnect.", '<a class="ef-gate-button" href="/">Open EventFlow</a>');
});
