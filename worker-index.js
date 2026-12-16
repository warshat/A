import { neon } from "@neondatabase/serverless";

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

function allowedOrigins(env) {
  return (env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
}

function cors(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization, x-bootstrap-key",
    "access-control-max-age": "86400",
    "vary": "Origin",
  };
}

function json(request, env, data, status = 200) {
  return response(data, status, cors(request, env));
}

function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(s) {
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}

async function hashPassword(password) {
  let hashStage = "random_salt";
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    hashStage = "import_key";
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    hashStage = "derive_bits";
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" }, key, 256
    );
    hashStage = "encode_hash";
    return `pbkdf2-sha256$210000$${b64(salt)}$${b64(new Uint8Array(bits))}`;
  } catch (error) {
    // Keep the underlying crypto error details out of logs and responses.
    const diagnostic = new Error("PASSWORD_HASH_FAILED");
    diagnostic.hashStage = hashStage;
    diagnostic.originalName = error?.name || "Error";
    diagnostic.originalCode = error?.code || "NO_CODE";
    throw diagnostic;
  }
}

async function verifyPassword(password, stored) {
  const p = String(stored || "").split("$");
  if (p.length !== 4 || p[0] !== "pbkdf2-sha256") return false;
  const iterations = Number(p[1]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: unb64(p[2]), iterations, hash: "SHA-256" }, key, 256
    );
    return equal(b64(new Uint8Array(bits)), p[3]);
  } catch { return false; }
}

async function sha256(value) {
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
}

function bearer(request) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer ([a-f0-9]{64})$/);
  return m ? m[1] : null;
}

function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function handle(request, env) {
  const ch = cors(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: ch });
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins(env).includes(origin)) return response({ error: "Origin not allowed" }, 403);
  if (!env.DATABASE_URL) return json(request, env, { error: "Database is not configured" }, 503);

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const sql = neon(env.DATABASE_URL);

  if (request.method === "GET" && path === "/api/health") {
    try {
      const rows = await sql`SELECT NOW() AS database_time`;
      return json(request, env, { status: "ok", database: "connected", time: rows[0].database_time });
    } catch (error) {
      console.error("HEALTH_CHECK_FAILED", {
        name: error?.name || "Error",
        code: error?.code || error?.cause?.code || "NO_CODE",
      });
      return json(request, env, { status: "error", database: "unavailable" }, 503);
    }
  }

  if (request.method === "GET" && path === "/setup") {
    const page = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>إعداد حساب المالك</title>
<style>
body{font-family:Arial,sans-serif;background:#f3f5f8;margin:0;padding:20px;color:#17202b}
main{max-width:520px;margin:20px auto;background:white;padding:24px;border-radius:14px;box-shadow:0 4px 22px #0001}
label{display:block;margin:14px 0 6px}input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #ccd2da;border-radius:8px;font-size:16px}
button{margin-top:18px;width:100%;padding:13px;border:0;border-radius:8px;background:#1d4ed8;color:white;font-size:16px}
#msg{white-space:pre-wrap;line-height:1.7;margin-top:16px}
</style><main><h2>إنشاء حساب المالك الأول</h2>
<p>إعداد لمرة واحدة. لا تشارك مفتاح الإعداد أو كلمة المرور مع أي شخص.</p>
<form id="f">
<label>مفتاح الإعداد السري</label><input name="secret" type="password" required autocomplete="off">
<label>اسم الشركة</label><input name="organization" required maxlength="160">
<label>اسم المالك</label><input name="displayName" required maxlength="120">
<label>البريد الإلكتروني</label><input name="email" type="email" required maxlength="254">
<label>كلمة المرور (12 حرفاً على الأقل)</label><input name="password" type="password" minlength="12" required autocomplete="new-password">
<button>إنشاء الحساب</button></form><div id="msg" role="status"></div></main>
<script>
document.getElementById('f').addEventListener('submit',async e=>{
 e.preventDefault();const f=e.currentTarget,b=f.querySelector('button'),m=document.getElementById('msg');
 b.disabled=true;m.textContent='جارٍ إنشاء الحساب...';
 const d=Object.fromEntries(new FormData(f).entries());
 try{const r=await fetch('/api/setup/owner',{method:'POST',headers:{'content-type':'application/json','x-bootstrap-key':d.secret},
 body:JSON.stringify({organization:d.organization,displayName:d.displayName,email:d.email,password:d.password})});
 const j=await r.json();m.textContent=r.ok?'تم إنشاء حساب المالك بنجاح. احتفظ ببيانات الدخول.':(j.error||'تعذر إكمال الإعداد.');
 if(r.ok)f.reset();else b.disabled=false;
 }catch{m.textContent='تعذر الاتصال بالخادم.';b.disabled=false;}
});
</script></html>`;
    return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  }

  if (request.method === "POST" && path === "/api/setup/owner") {
    const supplied = request.headers.get("x-bootstrap-key") || "";
    const expected = env.BOOTSTRAP_SECRET || "";
    if (expected.length < 32 || supplied.length !== expected.length || !equal(supplied, expected))
      return json(request, env, { error: "Setup authorization failed" }, 403);

    let body;
    try { body = await request.json(); } catch { return json(request, env, { error: "Invalid JSON" }, 400); }
    const organization = typeof body.organization === "string" ? body.organization.trim() : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!organization || organization.length > 160 || !displayName || displayName.length > 120 ||
        !validEmail(email) || password.length < 12 || password.length > 1024)
      return json(request, env, { error: "تحقق من الحقول. كلمة المرور يجب ألا تقل عن 12 محرفاً." }, 400);

    let setupStage = "unexpected";
    try {
      setupStage = "guard_table";
      await sql`CREATE TABLE IF NOT EXISTS app_setup_guard (
        id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
        completed_at TIMESTAMPTZ
      )`;

      setupStage = "password_hash";
      const passwordHash = await hashPassword(password);

      setupStage = "owner_insert_cte";
      const rows = await sql`
        WITH claim AS (
          INSERT INTO app_setup_guard (id, completed_at)
          SELECT TRUE, NULL
          WHERE NOT EXISTS (SELECT 1 FROM app_users)
            AND NOT EXISTS (SELECT 1 FROM app_setup_guard WHERE completed_at IS NOT NULL)
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        ),
        new_org AS (
          INSERT INTO organizations (name)
          SELECT ${organization} FROM claim RETURNING id
        ),
        new_user AS (
          INSERT INTO app_users (email, password_hash, display_name)
          SELECT ${email}, ${passwordHash}, ${displayName} FROM claim RETURNING id
        ),
        new_member AS (
          INSERT INTO organization_members (organization_id, user_id, role)
          SELECT new_org.id, new_user.id, 'owner' FROM new_org CROSS JOIN new_user RETURNING id
        ),
        finish AS (
          UPDATE app_setup_guard SET completed_at = NOW()
          WHERE id = TRUE AND EXISTS (SELECT 1 FROM new_member) RETURNING completed_at
        )
        SELECT completed_at FROM finish
      `;

      setupStage = "complete";
      if (!rows.length) return json(request, env, { error: "تم إنشاء حساب مسبقاً أو يوجد مستخدم بالفعل." }, 409);
      return json(request, env, { status: "owner_created" }, 201);
    } catch (error) {
      // Never log request body, password, bootstrap secret, SQL text, or raw error messages.
      console.error("OWNER_SETUP_FAILED", {
        stage: setupStage,
        hashStage: error?.hashStage || null,
        name: error?.originalName || error?.name || "Error",
        code: error?.originalCode || error?.code || error?.cause?.code || "NO_CODE",
        causeName: error?.cause?.name || null,
        causeCode: error?.cause?.code || null,
        constraint: error?.constraint || null,
        table: error?.table || null,
      });
      return json(request, env, {
        error: "تعذر إكمال الإعداد. راجع سجلات الخادم لمعرفة رمز الخطأ.",
        diagnosticId: "OWNER_SETUP_FAILED",
        diagnosticStage: setupStage
      }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/auth/login") {
    let body;
    try { body = await request.json(); } catch { return json(request, env, { error: "Invalid JSON" }, 400); }
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!validEmail(email) || !password || password.length > 1024)
      return json(request, env, { error: "Email or password is incorrect" }, 401);
    try {
      const users = await sql`SELECT id,email,display_name,password_hash FROM app_users WHERE email=${email} AND disabled_at IS NULL LIMIT 1`;
      const user = users[0];
      if (!user || !(await verifyPassword(password, user.password_hash)))
        return json(request, env, { error: "Email or password is incorrect" }, 401);
      const token = randomToken(), tokenHash = await sha256(token);
      const days = Math.min(Math.max(Number(env.SESSION_DAYS || 7), 1), 30);
      await sql`INSERT INTO user_sessions (user_id,token_hash,expires_at)
        VALUES (${user.id},${tokenHash},NOW()+(${days} * INTERVAL '1 day'))`;
      return json(request, env, { token, user: { id:user.id,email:user.email,displayName:user.display_name } });
    } catch (error) {
      console.error("LOGIN_FAILED", {
        name: error?.name || "Error",
        code: error?.code || error?.cause?.code || "NO_CODE",
      });
      return json(request, env, { error: "Login service temporarily unavailable" }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/auth/me") {
    try {
      const token = bearer(request);
      if (!token) return json(request, env, { error: "Authentication required" }, 401);
      const tokenHash = await sha256(token);
      const users = await sql`SELECT s.user_id,u.email,u.display_name FROM user_sessions s
        JOIN app_users u ON u.id=s.user_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL AND u.disabled_at IS NULL LIMIT 1`;
      const user = users[0];
      if (!user) return json(request, env, { error: "Authentication required" }, 401);
      const organizations = await sql`SELECT om.organization_id,om.role,o.name AS organization_name
        FROM organization_members om JOIN organizations o ON o.id=om.organization_id
        WHERE om.user_id=${user.user_id} AND o.deleted_at IS NULL ORDER BY o.name`;
      return json(request, env, { user:{id:user.user_id,email:user.email,displayName:user.display_name},organizations });
    } catch (error) {
      console.error("AUTH_ME_FAILED", {
        name: error?.name || "Error",
        code: error?.code || error?.cause?.code || "NO_CODE",
      });
      return json(request, env, { error: "Unable to load account" }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/auth/logout") {
    try {
      const token = bearer(request);
      if (token) {
        const tokenHash = await sha256(token);
        await sql`UPDATE user_sessions SET revoked_at=NOW() WHERE token_hash=${tokenHash} AND revoked_at IS NULL`;
      }
      return json(request, env, { status: "signed_out" });
    } catch (error) {
      console.error("LOGOUT_FAILED", {
        name: error?.name || "Error",
        code: error?.code || error?.cause?.code || "NO_CODE",
      });
      return json(request, env, { error: "Unable to sign out" }, 503);
    }
  }

  return json(request, env, { error: "Not found" }, 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      console.error("WORKER_UNHANDLED_ERROR", {
        name: error?.name || "Error",
        code: error?.code || error?.cause?.code || "NO_CODE",
      });
      return response({ error: "Internal server error" }, 500);
    }
  },
};
