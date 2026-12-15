import { neon } from "@neondatabase/serverless";

/**
 * Warshat Cloud API — initial authentication foundation.
 *
 * Required Worker secrets/vars:
 *   DATABASE_URL       Neon connection string (secret)
 *   SESSION_DAYS       Optional; defaults to 7
 *   ALLOWED_ORIGINS    Comma-separated exact origins, e.g. https://example.com
 *
 * This worker intentionally does not expose public registration or data mutation
 * routes yet. The first owner account must be provisioned through a separate,
 * protected setup step before login can succeed.
 */

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

function response(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function getAllowedOrigins(env) {
  return (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = getAllowedOrigins(env);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

function json(request, env, data, status = 200) {
  return response(data, status, corsHeaders(request, env));
}

function secureEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sha256(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return toBase64(new Uint8Array(digest));
}

async function verifyPassword(password, stored) {
  // Stored format: pbkdf2-sha256$iterations$saltBase64$hashBase64
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return false;

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: fromBase64(parts[2]),
        iterations,
        hash: "SHA-256",
      },
      key,
      256,
    );
    return secureEqual(toBase64(new Uint8Array(bits)), parts[3]);
  } catch {
    return false;
  }
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bearerToken(request) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer ([A-Za-z0-9]+)$/);
  return match ? match[1] : null;
}

function validEmail(value) {
  return typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function authenticate(request, env, sql) {
  const token = bearerToken(request);
  if (!token) return null;

  const tokenHash = await sha256(token);
  const rows = await sql`
    SELECT
      s.id AS session_id,
      u.id AS user_id,
      u.email,
      u.display_name
    FROM user_sessions s
    JOIN app_users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > NOW()
      AND s.revoked_at IS NULL
      AND u.disabled_at IS NULL
    LIMIT 1
  `;
  return rows[0] || null;
}

async function handleRequest(request, env) {
  const cors = corsHeaders(request, env);
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type, authorization",
        "access-control-max-age": "86400",
      },
    });
  }

  const origin = request.headers.get("Origin");
  if (origin && !getAllowedOrigins(env).includes(origin)) {
    return response({ error: "Origin not allowed" }, 403);
  }

  if (!env.DATABASE_URL) {
    return json(request, env, { error: "Server database is not configured" }, 503);
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const sql = neon(env.DATABASE_URL);

  if (request.method === "GET" && path === "/api/health") {
    try {
      const rows = await sql`SELECT NOW() AS database_time`;
      return json(request, env, {
        status: "ok",
        database: "connected",
        time: rows[0].database_time,
      });
    } catch {
      return json(request, env, { status: "error", database: "unavailable" }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/auth/login") {
    let body;
    try {
      body = await request.json();
    } catch {
      return json(request, env, { error: "Invalid JSON body" }, 400);
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!validEmail(email) || password.length < 1 || password.length > 1024) {
      return json(request, env, { error: "Email or password is incorrect" }, 401);
    }

    try {
      const users = await sql`
        SELECT id, email, display_name, password_hash
        FROM app_users
        WHERE email = ${email}
          AND disabled_at IS NULL
        LIMIT 1
      `;
      const user = users[0];

      // Use the same outward error for unknown users and wrong passwords.
      if (!user || !(await verifyPassword(password, user.password_hash))) {
        return json(request, env, { error: "Email or password is incorrect" }, 401);
      }

      const token = randomToken();
      const tokenHash = await sha256(token);
      const sessionDays = Math.min(
        Math.max(Number(env.SESSION_DAYS || 7), 1),
        30,
      );

      await sql`
        INSERT INTO user_sessions (user_id, token_hash, expires_at)
        VALUES (
          ${user.id},
          ${tokenHash},
          NOW() + (${sessionDays} * INTERVAL '1 day')
        )
      `;

      return json(request, env, {
        token,
        user: {
          id: user.id,
          email: user.email,
          displayName: user.display_name,
        },
      });
    } catch {
      return json(request, env, { error: "Login service temporarily unavailable" }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/auth/me") {
    try {
      const user = await authenticate(request, env, sql);
      if (!user) return json(request, env, { error: "Authentication required" }, 401);

      const memberships = await sql`
        SELECT
          om.organization_id,
          om.role,
          o.name AS organization_name
        FROM organization_members om
        JOIN organizations o ON o.id = om.organization_id
        WHERE om.user_id = ${user.user_id}
          AND o.deleted_at IS NULL
        ORDER BY o.name
      `;

      return json(request, env, {
        user: {
          id: user.user_id,
          email: user.email,
          displayName: user.display_name,
        },
        organizations: memberships,
      });
    } catch {
      return json(request, env, { error: "Unable to load account" }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/auth/logout") {
    try {
      const token = bearerToken(request);
      if (token) {
        const tokenHash = await sha256(token);
        await sql`
          UPDATE user_sessions
          SET revoked_at = NOW()
          WHERE token_hash = ${tokenHash}
            AND revoked_at IS NULL
        `;
      }
      return json(request, env, { status: "signed_out" });
    } catch {
      return json(request, env, { error: "Unable to sign out" }, 503);
    }
  }

  return json(request, env, { error: "Not found" }, 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch {
      return response({ error: "Internal server error" }, 500);
    }
  },
};
