import { neon } from "@neondatabase/serverless";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

function response(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}
function allowedOrigins(env) {
  return (env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
}
function cors(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "content-type, authorization, x-bootstrap-key, x-organization-id",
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
async function sha256(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
async function sha256Hex(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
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
      console.error("HEALTH_CHECK_FAILED", { name: error?.name || "Error", code: error?.code || error?.cause?.code || "NO_CODE" });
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
    return new Response(page, { headers: { ...JSON_HEADERS, "content-type": "text/html; charset=utf-8" } });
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

    let setupStage = "password_hash";
    try {
      const hashed = await sql`SELECT crypt(${password}, gen_salt('bf', 12)) AS password_hash`;
      const passwordHash = hashed[0]?.password_hash;
      if (typeof passwordHash !== "string" || !passwordHash.startsWith("$2")) throw new Error("BCRYPT_HASH_FAILED");

      setupStage = "guard_table";
      await sql`CREATE TABLE IF NOT EXISTS app_setup_guard (
        id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
        completed_at TIMESTAMPTZ
      )`;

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
          INSERT INTO app_users (email, password_hash, display_name, password_changed_at)
          SELECT ${email}, ${passwordHash}, ${displayName}, NOW() FROM claim RETURNING id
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
      console.error("OWNER_SETUP_FAILED", {
        stage: setupStage, name: error?.name || "Error",
        code: error?.code || error?.cause?.code || "NO_CODE",
        causeName: error?.cause?.name || null, causeCode: error?.cause?.code || null,
        constraint: error?.constraint || null, table: error?.table || null,
      });
      return json(request, env, {
        error: "تعذر إكمال الإعداد. راجع سجلات الخادم لمعرفة رمز الخطأ.",
        diagnosticId: "OWNER_SETUP_FAILED", diagnosticStage: setupStage
      }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/auth/login") {
    let body;
    try { body = await request.json(); } catch { return json(request, env, { error: "Invalid JSON" }, 400); }
    // `identifier` is the preferred field; `email` remains supported for older clients.
    // Owners continue to sign in with email, while provisioned subaccounts may use login_name.
    const identifier = typeof body.identifier === "string" ? body.identifier.trim() :
      (typeof body.email === "string" ? body.email.trim() : "");
    const password = typeof body.password === "string" ? body.password : "";
    const looksLikeEmail = validEmail(identifier);
    const looksLikeLoginName = identifier.length >= 3 && identifier.length <= 80 &&
      !/[\s\x00-\x1f\x7f]/.test(identifier);
    if ((!looksLikeEmail && !looksLikeLoginName) || !password || password.length > 1024)
      return json(request, env, { error: "Login name/email or password is incorrect" }, 401);
    try {
      // Persistent per-identifier + per-IP throttling; only a one-way hash is stored.
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const attemptKey = await sha256Hex(`${identifier.toLowerCase()}|${clientIp}`);
      await sql`DELETE FROM auth_login_attempts WHERE updated_at < NOW()-INTERVAL '2 days'`;
      const attemptRows = await sql`SELECT failed_attempts,locked_until,window_started_at
        FROM auth_login_attempts WHERE attempt_key=${attemptKey} LIMIT 1`;
      const attempt = attemptRows[0];
      if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now())
        return json(request, env, { error: "Login temporarily unavailable. Try again later." }, 429);

      // Fetch at most two matches so a collision between an email and another user's
      // login name fails closed rather than authenticating an arbitrary account.
      const users = await sql`SELECT id,email,login_name,display_name,
        (password_hash = crypt(${password}, password_hash)) AS password_ok
        FROM app_users
        WHERE disabled_at IS NULL
          AND (lower(email)=lower(${identifier}) OR lower(login_name)=lower(${identifier}))
        LIMIT 2`;
      if (users.length !== 1 || users[0].password_ok !== true) {
        await sql`INSERT INTO auth_login_attempts (attempt_key,failed_attempts,window_started_at,locked_until,updated_at)
          VALUES (${attemptKey},1,NOW(),NULL,NOW())
          ON CONFLICT (attempt_key) DO UPDATE SET
            failed_attempts=CASE WHEN auth_login_attempts.window_started_at < NOW()-INTERVAL '15 minutes'
              THEN 1 ELSE auth_login_attempts.failed_attempts+1 END,
            window_started_at=CASE WHEN auth_login_attempts.window_started_at < NOW()-INTERVAL '15 minutes'
              THEN NOW() ELSE auth_login_attempts.window_started_at END,
            locked_until=CASE WHEN (CASE WHEN auth_login_attempts.window_started_at < NOW()-INTERVAL '15 minutes'
              THEN 1 ELSE auth_login_attempts.failed_attempts+1 END) >= 8
              THEN NOW()+INTERVAL '15 minutes' ELSE auth_login_attempts.locked_until END,
            updated_at=NOW()`;
        return json(request, env, { error: "Login name/email or password is incorrect" }, 401);
      }
      await sql`DELETE FROM auth_login_attempts WHERE attempt_key=${attemptKey}`;
      const user = users[0];
      const token = randomToken(), tokenHash = await sha256(token);
      const days = Math.min(Math.max(Number(env.SESSION_DAYS || 7), 1), 30);
      await sql`INSERT INTO user_sessions (user_id,token_hash,expires_at)
        VALUES (${user.id},${tokenHash},NOW()+(${days} * INTERVAL '1 day'))`;
      return json(request, env, { token, user: {
        id:user.id,email:user.email,loginName:user.login_name || null,displayName:user.display_name
      } });
    } catch (error) {
      console.error("LOGIN_FAILED", { name: error?.name || "Error", code: error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error: "Login service temporarily unavailable" }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/auth/me") {
    try {
      const token = bearer(request);
      if (!token) return json(request, env, { error: "Authentication required" }, 401);
      const tokenHash = await sha256(token);
      const users = await sql`SELECT s.user_id,u.email,u.login_name,u.display_name,u.phone,u.password_changed_at,u.recovery_code_created_at FROM user_sessions s
        JOIN app_users u ON u.id=s.user_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL AND u.disabled_at IS NULL LIMIT 1`;
      const user = users[0];
      if (!user) return json(request, env, { error: "Authentication required" }, 401);
      const organizations = await sql`SELECT om.id AS member_id,om.organization_id,om.role,om.legacy_user_id,
        om.allowed_workshops,om.permissions,om.member_status,o.name AS organization_name,
        COALESCE((SELECT jsonb_agg(COALESCE(w.legacy_id,w.id::text)) FROM workshops w
          WHERE w.organization_id=om.organization_id
            AND w.id::text IN (SELECT jsonb_array_elements_text(om.allowed_workshops))), '[]'::jsonb) AS allowed_workshop_legacy_ids,
        CASE WHEN jsonb_typeof(om.permissions->'filesWorkshops')='array' THEN
          COALESCE((SELECT jsonb_agg(COALESCE(w.legacy_id,w.id::text)) FROM workshops w
            WHERE w.organization_id=om.organization_id
              AND w.id::text IN (SELECT jsonb_array_elements_text(om.permissions->'filesWorkshops'))), '[]'::jsonb)
          ELSE NULL END AS files_workshop_legacy_ids
        FROM organization_members om JOIN organizations o ON o.id=om.organization_id
        WHERE om.user_id=${user.user_id} AND om.member_status='active'
          AND o.deleted_at IS NULL ORDER BY o.name`;
      return json(request, env, { user:{id:user.user_id,email:user.email,loginName:user.login_name || null,displayName:user.display_name,phone:user.phone || "",passwordResetRequired:user.password_changed_at === null,hasRecoveryCode:!!user.recovery_code_created_at && new Date(user.recovery_code_created_at).getTime() > Date.now() - 180*24*60*60*1000},organizations });
    } catch (error) {
      console.error("AUTH_ME_FAILED", { name: error?.name || "Error", code: error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error: "Unable to load account" }, 503);
    }
  }

// Insert this block after /api/auth/me and before the transitional /api/state route.
// It provides tenant-scoped account administration. Passwords are hashed only in PostgreSQL.
const memberRoute = path.match(/^\/api\/orgs\/([0-9a-f-]{36})\/members(?:\/([0-9a-f-]{36}))?$/i);
if (memberRoute && ["GET", "POST", "PATCH", "DELETE"].includes(request.method)) {
  const organizationId = memberRoute[1];
  const memberId = memberRoute[2] || null;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(organizationId) || (memberId && !uuidPattern.test(memberId)))
    return json(request, env, { error: "Invalid identifier" }, 400);
  const token = bearer(request);
  if (!token) return json(request, env, { error: "Authentication required" }, 401);
  try {
    const tokenHash = await sha256(token);
    const actors = await sql`SELECT s.user_id, om.id AS actor_member_id, om.role, om.allowed_workshops
      FROM user_sessions s JOIN app_users u ON u.id=s.user_id
      JOIN organization_members om ON om.user_id=u.id AND om.organization_id=${organizationId}
      JOIN organizations o ON o.id=om.organization_id
      WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL
        AND u.disabled_at IS NULL AND om.member_status='active' AND o.deleted_at IS NULL LIMIT 1`;
    const actor = actors[0];
    if (!actor) return json(request, env, { error: "Organization access denied" }, 403);
    if (!["owner", "manager"].includes(actor.role))
      return json(request, env, { error: "Insufficient permissions" }, 403);

    const canManageManagers = actor.role === "owner";
    const actorHasFullWorkshopScope = canManageManagers || (actor.role === "manager" && (!Array.isArray(actor.allowed_workshops) || actor.allowed_workshops.length === 0));
    const actorWorkshopScope = actorHasFullWorkshopScope ? null : new Set(Array.isArray(actor.allowed_workshops) ? actor.allowed_workshops : []);
    const withinActorScope = ids => actorHasFullWorkshopScope || (Array.isArray(ids) && ids.every(id => actorWorkshopScope.has(id)));
    const resolveWorkshopIds = async values => {
      if (!Array.isArray(values) || values.length > 500) return null;
      const keys = [...new Set(values.map(value => typeof value === "string" ? value.trim() : ""))];
      if (keys.some(value => !value || value.length > 120)) return null;
      if (!keys.length) return [];
      const found = await sql`SELECT id FROM workshops
        WHERE organization_id=${organizationId} AND deleted_at IS NULL
          AND (id::text = ANY(${keys}::text[]) OR legacy_id = ANY(${keys}::text[]))`;
      if (found.length !== keys.length) return null;
      return found.map(row => row.id);
    };
    const safePermissions = (value) => {
      const allowed = ["addEditTx","deleteTx","addWs","editWs","toggleWs","deleteWs","printExport","useOwnPrintInfo","editOwnProfile","manageCats","manageProfessionCats","filesView","filesDownload","filesUpload","filesDelete","filesManageCats"];
      const out = {};
      for (const key of allowed) out[key] = value && value[key] === true;
      out.filesWorkshops = value && Array.isArray(value.filesWorkshops) ? [...new Set(value.filesWorkshops)] : null;
      return out;
    };
    const validLogin = value => typeof value === "string" && value.trim().length >= 2 && value.trim().length <= 80 && !/[\s\x00-\x1f\x7f]/.test(value.trim());
    const validName = value => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 120;
    if (request.method === "GET") {
      const rows = await sql`SELECT om.id AS member_id,om.user_id,om.role,om.legacy_user_id,
        om.allowed_workshops,om.permissions,om.member_status,u.login_name,u.email,u.display_name,u.phone,u.disabled_at,u.password_changed_at
        FROM organization_members om JOIN app_users u ON u.id=om.user_id
        WHERE om.organization_id=${organizationId} AND om.member_status='active' AND om.role <> 'owner'
        ORDER BY CASE om.role WHEN 'manager' THEN 1 ELSE 2 END,u.display_name`;
      const visible = rows.filter(r => canManageManagers || (r.role === "user" && withinActorScope(r.allowed_workshops || [])));
      const allScopeIds = [...new Set(visible.flatMap(r => [
        ...(r.allowed_workshops || []), ...(Array.isArray(r.permissions?.filesWorkshops) ? r.permissions.filesWorkshops : [])
      ]))];
      const scopeRows = allScopeIds.length ? await sql`SELECT id::text AS id_text,legacy_id FROM workshops
        WHERE organization_id=${organizationId} AND id = ANY(${allScopeIds}::uuid[])` : [];
      const legacyByUuid = new Map(scopeRows.map(r => [r.id_text, r.legacy_id || r.id_text]));
      const asLegacyIds = ids => (ids || []).map(id => legacyByUuid.get(String(id)) || String(id));
      return json(request, env, { members: visible.map(r => ({
        id:r.member_id, userId:r.user_id, username:r.login_name, displayName:r.display_name,
        phone:r.phone || "", role:r.role === "manager" ? "manager" : r.role === "owner" ? "owner" : "sub",
        allowedWorkshops:asLegacyIds(r.allowed_workshops), filesWorkshops:Array.isArray(r.permissions?.filesWorkshops) ? asLegacyIds(r.permissions.filesWorkshops) : null,
        permissions:r.role === "manager" || r.role === "owner" ? null : r.permissions || {},
        legacyUserId:r.legacy_user_id || null, status:r.member_status,passwordResetRequired:r.password_changed_at === null
      })) });
    }

    let body = {};
    if (request.method !== "DELETE") {
      try { body = await request.json(); } catch { return json(request, env, { error: "Invalid JSON" }, 400); }
    }
    if (request.method === "POST") {
      const username = typeof body.username === "string" ? body.username.trim() : "";
      const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (body.role !== undefined && !["sub", "manager"].includes(body.role)) return json(request, env, { error: "Invalid account role" }, 400);
      const role = body.role === "manager" && canManageManagers ? "manager" : "user";
      if (!validLogin(username) || !validName(displayName) || password.length < 12 || password.length > 1024)
        return json(request, env, { error: "اسم الدخول أو الاسم غير صالح، وكلمة المرور يجب أن تكون 12 محرفاً على الأقل." }, 400);
      if (body.role === "manager" && !canManageManagers) return json(request, env, { error: "Only the owner can create managers" }, 403);
      if (body.allowedWorkshops !== undefined && !Array.isArray(body.allowedWorkshops))
        return json(request, env, { error: "Invalid workshop permissions" }, 400);
      const allowedInput = Array.isArray(body.allowedWorkshops) ? [...new Set(body.allowedWorkshops)] : [];
      const allowed = await resolveWorkshopIds(allowedInput);
      if (allowed === null) return json(request, env, { error: "Invalid workshop permissions" }, 400);
      if (!withinActorScope(allowed)) return json(request, env, { error: "لا يمكنك منح صلاحيات على ورشات خارج نطاقك." }, 403);
      let fileScopeInput = role === "manager" ? [] : (body.filesWorkshops === undefined ? body.permissions?.filesWorkshops : body.filesWorkshops);
      if (fileScopeInput !== undefined && fileScopeInput !== null && !Array.isArray(fileScopeInput))
        return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      let fileScopeIds = role === "manager" ? [] : fileScopeInput == null ? allowed : await resolveWorkshopIds(fileScopeInput);
      if (fileScopeIds === null) return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      if (!withinActorScope(fileScopeIds) || fileScopeIds.some(id => !allowed.includes(id)))
        return json(request, env, { error: "لا يمكنك منح صلاحيات ملفات خارج نطاق الورشات المحددة للحساب." }, 403);
      const permissions = role === "manager" ? {} : safePermissions({ ...(body.permissions || {}), filesWorkshops: fileScopeIds });
      const identityCollision = await sql`SELECT id FROM app_users WHERE lower(email)=lower(${username}) OR lower(login_name)=lower(${username}) LIMIT 1`;
      if (identityCollision.length) return json(request, env, { error: "اسم الدخول مستخدم مسبقاً." }, 409);
      if (phone.length > 40) return json(request, env, { error: "Invalid phone number" }, 400);
      if (permissions.filesWorkshops && permissions.filesWorkshops.some(id => typeof id !== "string" || !uuidPattern.test(id))) return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      if (permissions.filesWorkshops?.length) {
        const fileWs = await sql`SELECT id FROM workshops WHERE organization_id=${organizationId} AND id = ANY(${permissions.filesWorkshops}::uuid[]) AND deleted_at IS NULL`;
        if (fileWs.length !== permissions.filesWorkshops.length) return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      }
      const hashed = await sql`SELECT crypt(${password},gen_salt('bf',12)) AS hash`;
      const hash = hashed[0]?.hash;
      if (typeof hash !== "string" || !hash.startsWith("$2")) throw new Error("BCRYPT_HASH_FAILED");
      let created;
      try {
        created = await sql`WITH new_user AS (
            INSERT INTO app_users (email,login_name,password_hash,display_name,phone,password_changed_at)
            VALUES (NULL,${username},${hash},${displayName},${phone || null},NOW()) RETURNING id
          ), new_member AS (
            INSERT INTO organization_members
              (organization_id,user_id,role,allowed_workshops,permissions,member_status)
            SELECT ${organizationId},id,${role},${JSON.stringify(allowed)}::jsonb,${JSON.stringify(permissions)}::jsonb,'active'
            FROM new_user RETURNING id
          ), audit_entry AS (
            INSERT INTO audit_logs (organization_id,user_id,action,table_name,record_id,details)
            SELECT ${organizationId},${actor.user_id},'member_created','organization_members',id,
              ${JSON.stringify({ role, loginName: username })}::jsonb FROM new_member RETURNING id
          ) SELECT new_member.id FROM new_member CROSS JOIN audit_entry`;
      } catch (e) {
        if (e?.code === "23505") return json(request, env, { error: "اسم الدخول مستخدم مسبقاً." }, 409);
        throw e;
      }
      return json(request, env, { status:"created", id:created[0].id }, 201);
    }

    if (!memberId) return json(request, env, { error: "Member id is required" }, 400);
    const targets = await sql`SELECT om.id,om.user_id,om.role,om.member_status,om.permissions,om.allowed_workshops,u.login_name
      FROM organization_members om JOIN app_users u ON u.id=om.user_id
      WHERE om.id=${memberId} AND om.organization_id=${organizationId} LIMIT 1`;
    const target = targets[0];
    if (!target || target.role === "owner") return json(request, env, { error: "Account not found" }, 404);
    if (target.role === "manager" && !canManageManagers) return json(request, env, { error: "Only the owner can manage managers" }, 403);
    if (!canManageManagers && !withinActorScope(target.allowed_workshops || []))
      return json(request, env, { error: "هذا الحساب يتضمن ورشات خارج نطاق صلاحيتك." }, 403);

    if (request.method === "PATCH") {
      const username = body.username === undefined ? target.login_name : String(body.username).trim();
      const displayName = body.displayName === undefined ? null : String(body.displayName).trim();
      const phone = body.phone === undefined ? null : String(body.phone).trim();
      const password = body.password === undefined ? "" : String(body.password);
      if (!validLogin(username) || (displayName !== null && !validName(displayName)) || (password && (password.length < 12 || password.length > 1024)))
        return json(request, env, { error: "Invalid account data. New passwords must be at least 12 characters." }, 400);
      if (body.role !== undefined && !["sub", "manager"].includes(body.role)) return json(request, env, { error: "Invalid account role" }, 400);
      const role = body.role === undefined ? target.role : body.role === "manager" && canManageManagers ? "manager" : "user";
      if (body.role === "manager" && !canManageManagers) return json(request, env, { error: "Only the owner can assign manager role" }, 403);
      let allowed = null;
      if (body.allowedWorkshops !== undefined) {
        if (!Array.isArray(body.allowedWorkshops)) return json(request, env, { error: "Invalid workshop permissions" }, 400);
        allowed = await resolveWorkshopIds([...new Set(body.allowedWorkshops)]);
        if (allowed === null) return json(request, env, { error: "Invalid workshop permissions" }, 400);
        if (!withinActorScope(allowed)) return json(request, env, { error: "لا يمكنك منح صلاحيات على ورشات خارج نطاقك." }, 403);
      }
      let fileScopeInput = role === "manager" ? [] : (body.filesWorkshops !== undefined ? body.filesWorkshops :
        body.permissions?.filesWorkshops !== undefined ? body.permissions.filesWorkshops : target.permissions?.filesWorkshops ?? null);
      if (fileScopeInput !== undefined && fileScopeInput !== null && !Array.isArray(fileScopeInput))
        return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      const effectiveAllowed = allowed === null ? (target.allowed_workshops || []) : allowed;
      const fileScopeIds = role === "manager" ? [] : fileScopeInput == null ? effectiveAllowed : await resolveWorkshopIds(fileScopeInput);
      if (fileScopeIds === null) return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      if (!withinActorScope(fileScopeIds) || fileScopeIds.some(id => !effectiveAllowed.includes(id)))
        return json(request, env, { error: "لا يمكنك منح صلاحيات ملفات خارج نطاق الورشات المحددة للحساب." }, 403);
      const permissionsChanged = body.permissions !== undefined || body.filesWorkshops !== undefined ||
        body.role !== undefined || (body.allowedWorkshops !== undefined && target.permissions?.filesWorkshops == null);
      const permissions = role === "manager" ? {} : permissionsChanged
        ? safePermissions({ ...(target.permissions || {}), ...(body.permissions || {}), filesWorkshops: fileScopeIds }) : null;
      const identityCollision = await sql`SELECT id FROM app_users WHERE id<>${target.user_id} AND (lower(email)=lower(${username}) OR lower(login_name)=lower(${username})) LIMIT 1`;
      if (identityCollision.length) return json(request, env, { error: "اسم الدخول مستخدم مسبقاً." }, 409);
      if (phone !== null && phone.length > 40) return json(request, env, { error: "Invalid phone number" }, 400);
      if (permissions?.filesWorkshops && permissions.filesWorkshops.some(id => typeof id !== "string" || !uuidPattern.test(id))) return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      if (permissions?.filesWorkshops?.length) {
        const fileWs = await sql`SELECT id FROM workshops WHERE organization_id=${organizationId} AND id = ANY(${permissions.filesWorkshops}::uuid[]) AND deleted_at IS NULL`;
        if (fileWs.length !== permissions.filesWorkshops.length) return json(request, env, { error: "Invalid file workshop permissions" }, 400);
      }
      try {
        await sql`WITH updated_user AS (
            UPDATE app_users SET login_name=${username},display_name=COALESCE(${displayName},display_name),
              phone=CASE WHEN ${body.phone !== undefined} THEN ${phone} ELSE phone END,
              password_hash=CASE WHEN ${password !== ""} THEN crypt(${password},gen_salt('bf',12)) ELSE password_hash END,
              password_changed_at=CASE WHEN ${password !== ""} THEN NOW() ELSE password_changed_at END
            WHERE id=${target.user_id} RETURNING id
          ), updated_member AS (
            UPDATE organization_members SET role=${role},
              allowed_workshops=COALESCE(${allowed === null ? null : JSON.stringify(allowed)}::jsonb,allowed_workshops),
              permissions=COALESCE(${permissions === null ? null : JSON.stringify(permissions)}::jsonb,permissions)
            FROM updated_user WHERE organization_members.id=${memberId}
              AND organization_members.organization_id=${organizationId} RETURNING organization_members.id
          ), audit_entry AS (
            INSERT INTO audit_logs (organization_id,user_id,action,table_name,record_id,details)
            SELECT ${organizationId},${actor.user_id},'member_updated','organization_members',id,
              ${JSON.stringify({ role, loginName: username, passwordChanged: password !== "" })}::jsonb
            FROM updated_member RETURNING id
          ) SELECT updated_member.id FROM updated_member CROSS JOIN audit_entry`;
      } catch (e) {
        if (e?.code === "23505") return json(request, env, { error: "اسم الدخول مستخدم مسبقاً." }, 409);
        throw e;
      }
      if (password) await sql`UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=${target.user_id} AND revoked_at IS NULL`;
      return json(request, env, { status:"updated" });
    }

    if (request.method === "DELETE") {
      const disabled = await sql`WITH updated_member AS (
          UPDATE organization_members SET member_status='disabled'
          WHERE id=${memberId} AND organization_id=${organizationId} AND member_status='active'
          RETURNING id
        ), audit_entry AS (
          INSERT INTO audit_logs (organization_id,user_id,action,table_name,record_id,details)
          SELECT ${organizationId},${actor.user_id},'member_disabled','organization_members',id,
            ${JSON.stringify({ loginName: target.login_name })}::jsonb
          FROM updated_member RETURNING id
        ) SELECT updated_member.id FROM updated_member CROSS JOIN audit_entry`;
      if (!disabled.length) return json(request, env, { error:"Account is already disabled" }, 409);
      return json(request, env, { status:"disabled" });
    }
  } catch (error) {
    console.error("MEMBER_MANAGEMENT_FAILED", { name:error?.name || "Error", code:error?.code || error?.cause?.code || "NO_CODE" });
    return json(request, env, { error:"تعذر تنفيذ إدارة الحساب. لم يتم إرجاع بيانات حساسة." }, 503);
  }
}




  if (request.method === "POST" && path === "/api/auth/recovery-code") {
    const token = bearer(request);
    if (!token) return json(request, env, { error:"Authentication required" }, 401);
    const organizationId = request.headers.get("x-organization-id") || "";
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(organizationId)) return json(request, env, { error:"Invalid organizationId" }, 400);
    let body; try { body = await request.json(); } catch { return json(request, env, { error:"Invalid JSON" }, 400); }
    const password = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    if (!password || password.length > 1024) return json(request, env, { error:"أدخل كلمة المرور الحالية." }, 400);
    try {
      const tokenHash = await sha256(token);
      const sessions = await sql`SELECT s.user_id,u.password_hash FROM user_sessions s JOIN app_users u ON u.id=s.user_id
        JOIN organization_members om ON om.user_id=u.id AND om.organization_id=${organizationId} AND om.member_status='active'
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL AND u.disabled_at IS NULL LIMIT 1`;
      if (!sessions.length) return json(request, env, { error:"Authentication required" }, 401);
      const checked = await sql`SELECT crypt(${password},${sessions[0].password_hash})=${sessions[0].password_hash} AS valid`;
      if (!checked[0]?.valid) return json(request, env, { error:"كلمة المرور الحالية غير صحيحة." }, 403);
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const code = [...bytes].map(x => x.toString(16).padStart(2,'0')).join('').toUpperCase();
      const updated = await sql`WITH changed AS (
          UPDATE app_users SET recovery_code_hash=crypt(${code},gen_salt('bf',12)),recovery_code_created_at=NOW()
          WHERE id=${sessions[0].user_id} RETURNING id
        ), audit AS (
          INSERT INTO audit_logs (organization_id,user_id,action,table_name,record_id,details)
          SELECT ${organizationId},id,'recovery_code_generated','app_users',id,'{}'::jsonb FROM changed RETURNING id
        ) SELECT changed.id FROM changed CROSS JOIN audit`;
      if (!updated.length) return json(request, env, { error:"تعذر إنشاء رمز الاستعادة." }, 503);
      return json(request, env, { status:"created", recoveryCode:code, note:"احفظ الرمز خارج الموقع؛ لن يظهر مرة ثانية." });
    } catch (error) {
      console.error("RECOVERY_CODE_CREATE_FAILED", { name:error?.name || "Error", code:error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error:"تعذر إنشاء رمز الاستعادة." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/auth/recover") {
    let body; try { body = await request.json(); } catch { return json(request, env, { error:"Invalid JSON" }, 400); }
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
    const recoveryCode = typeof body.recoveryCode === 'string' ? body.recoveryCode.trim().toUpperCase() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (identifier.length < 2 || identifier.length > 120 || !/^[A-F0-9]{32}$/.test(recoveryCode) || newPassword.length < 12 || newPassword.length > 1024)
      return json(request, env, { error:"بيانات الاستعادة غير صالحة." }, 400);
    try {
      const identifierHash = await sha256(identifier);
      const attempts = await sql`SELECT failed_attempts,locked_until FROM auth_recovery_attempts WHERE identifier_hash=${identifierHash} LIMIT 1`;
      if (attempts[0]?.locked_until && new Date(attempts[0].locked_until).getTime() > Date.now())
        return json(request, env, { error:"محاولات كثيرة. انتظر 15 دقيقة ثم حاول مجدداً." }, 429);
      const users = await sql`SELECT id,recovery_code_hash,recovery_code_created_at FROM app_users
        WHERE disabled_at IS NULL AND (lower(email)=${identifier} OR lower(login_name)=${identifier}) LIMIT 2`;
      let valid = users.length === 1 && !!users[0].recovery_code_hash &&
        !!users[0].recovery_code_created_at && new Date(users[0].recovery_code_created_at).getTime() > Date.now() - 180*24*60*60*1000;
      if (valid) {
        const checked = await sql`SELECT crypt(${recoveryCode},${users[0].recovery_code_hash})=${users[0].recovery_code_hash} AS valid`;
        valid = checked[0]?.valid === true;
      }
      if (!valid) {
        await sql`INSERT INTO auth_recovery_attempts (identifier_hash,failed_attempts,updated_at)
          VALUES (${identifierHash},1,NOW())
          ON CONFLICT (identifier_hash) DO UPDATE SET failed_attempts=auth_recovery_attempts.failed_attempts+1,
            locked_until=CASE WHEN auth_recovery_attempts.failed_attempts+1>=5 THEN NOW()+INTERVAL '15 minutes' ELSE auth_recovery_attempts.locked_until END,
            updated_at=NOW()`;
        return json(request, env, { error:"تعذر التحقق من رمز الاستعادة. راجع البيانات وحاول مجدداً." }, 400);
      }
      await sql.transaction([
        sql`UPDATE app_users SET password_hash=crypt(${newPassword},gen_salt('bf',12)),password_changed_at=NOW(),
          recovery_code_hash=NULL,recovery_code_created_at=NULL WHERE id=${users[0].id}`,
        sql`UPDATE user_sessions SET revoked_at=NOW() WHERE user_id=${users[0].id} AND revoked_at IS NULL`,
        sql`DELETE FROM auth_recovery_attempts WHERE identifier_hash=${identifierHash}`,
      ]);
      return json(request, env, { status:"recovered", message:"تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة." });
    } catch (error) {
      console.error("ACCOUNT_RECOVERY_FAILED", { name:error?.name || "Error", code:error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error:"تعذر إكمال استعادة الحساب." }, 503);
    }
  }

  if (request.method === "POST" && path === "/api/auth/verify") {
    const token = bearer(request);
    if (!token) return json(request, env, { error: "Authentication required" }, 401);
    let body; try { body = await request.json(); } catch { return json(request, env, { error: "Invalid JSON" }, 400); }
    const password = typeof body.password === "string" ? body.password : "";
    if (!password || password.length > 1024) return json(request, env, { error: "Invalid password" }, 400);
    try {
      const tokenHash = await sha256(token);
      const users = await sql`SELECT u.id,u.password_hash FROM user_sessions s JOIN app_users u ON u.id=s.user_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL AND u.disabled_at IS NULL LIMIT 1`;
      if (!users.length) return json(request, env, { error: "Authentication required" }, 401);
      const checked = await sql`SELECT crypt(${password},${users[0].password_hash})=${users[0].password_hash} AS valid`;
      if (!checked[0]?.valid) return json(request, env, { error: "Current password is incorrect" }, 403);
      return json(request, env, { verified:true });
    } catch (error) {
      console.error("PASSWORD_VERIFY_FAILED", { name:error?.name || "Error", code:error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error:"تعذر التحقق من كلمة المرور." }, 503);
    }
  }

  if (request.method === "PATCH" && path === "/api/auth/profile") {
    const token = bearer(request);
    if (!token) return json(request, env, { error: "Authentication required" }, 401);
    const organizationId = request.headers.get("x-organization-id") || "";
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(organizationId)) return json(request, env, { error:"Invalid organizationId" }, 400);
    let body; try { body = await request.json(); } catch { return json(request, env, { error:"Invalid JSON" }, 400); }
    const displayName = body.displayName === undefined ? null : String(body.displayName).trim();
    const phone = body.phone === undefined ? null : String(body.phone).trim();
    const loginName = body.loginName === undefined ? null : String(body.loginName).trim();
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
    const validLoginName = value => typeof value === "string" && value.length >= 2 && value.length <= 80 && !/[\s\x00-\x1f\x7f]/.test(value);
    const validDisplayName = value => typeof value === "string" && value.length >= 2 && value.length <= 100 && !/[\x00-\x1f\x7f]/.test(value);
    if ((loginName !== null && !validLoginName(loginName)) || (displayName !== null && !validDisplayName(displayName)) ||
        (phone !== null && phone.length > 40) || (newPassword && (newPassword.length < 12 || newPassword.length > 1024)))
      return json(request, env, { error:"بيانات الحساب غير صالحة. كلمة المرور الجديدة يجب أن تكون 12 محرفاً على الأقل." }, 400);
    if (loginName === null && displayName === null && phone === null && !newPassword)
      return json(request, env, { error:"لا توجد تغييرات للحفظ." }, 400);
    try {
      const tokenHash = await sha256(token);
      const sessions = await sql`SELECT s.id AS session_id,s.user_id,u.password_hash,u.display_name FROM user_sessions s
        JOIN app_users u ON u.id=s.user_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL AND u.disabled_at IS NULL LIMIT 1`;
      const session = sessions[0];
      if (!session) return json(request, env, { error:"Authentication required" }, 401);
      const memberships = await sql`SELECT role,permissions FROM organization_members
        WHERE user_id=${session.user_id} AND organization_id=${organizationId} AND member_status='active' LIMIT 1`;
      const membership = memberships[0];
      if (!membership) return json(request, env, { error:"Organization access denied" }, 403);
      const changesIdentity = loginName !== null || newPassword !== "";
      if (changesIdentity) {
        if (!currentPassword) return json(request, env, { error:"أدخل كلمة المرور الحالية لتأكيد التغيير." }, 400);
        const checked = await sql`SELECT crypt(${currentPassword},${session.password_hash})=${session.password_hash} AS valid`;
        if (!checked[0]?.valid) return json(request, env, { error:"كلمة المرور الحالية غير صحيحة." }, 403);
      }
      const profileFieldsChanged = displayName !== null || phone !== null || loginName !== null;
      const firstProfileCompletion = !session.display_name && loginName === null && !newPassword;
      if (membership.role === 'user' && profileFieldsChanged && membership.permissions?.editOwnProfile !== true && !firstProfileCompletion)
        return json(request, env, { error:"لا تملك صلاحية تعديل بيانات الملف الشخصي." }, 403);
      if (loginName !== null) {
        const collisions = await sql`SELECT id FROM app_users WHERE
          (id<>${session.user_id} AND (lower(email)=lower(${loginName}) OR lower(login_name)=lower(${loginName})))
          OR (id=${session.user_id} AND lower(email)=lower(${loginName})) LIMIT 1`;
        if (collisions.length) return json(request, env, { error:"اسم الدخول مستخدم مسبقاً." }, 409);
      }
      const updated = await sql`WITH changed AS (
          UPDATE app_users SET
            login_name=CASE WHEN ${loginName !== null} THEN ${loginName} ELSE login_name END,
            display_name=CASE WHEN ${displayName !== null} THEN ${displayName} ELSE display_name END,
            phone=CASE WHEN ${phone !== null} THEN ${phone} ELSE phone END,
            password_hash=CASE WHEN ${newPassword !== ""} THEN crypt(${newPassword},gen_salt('bf',12)) ELSE password_hash END,
            password_changed_at=CASE WHEN ${newPassword !== ""} THEN NOW() ELSE password_changed_at END
          WHERE id=${session.user_id} RETURNING id,login_name,display_name,phone
        ), audit AS (
          INSERT INTO audit_logs (organization_id,user_id,action,table_name,record_id,details)
          SELECT ${organizationId},${session.user_id},'profile_updated','app_users',id,
            ${JSON.stringify({loginNameChanged:loginName!==null,passwordChanged:newPassword!==""})}::jsonb FROM changed RETURNING id
        ) SELECT changed.id,changed.login_name,changed.display_name,changed.phone FROM changed CROSS JOIN audit`;
      if (newPassword) await sql`UPDATE user_sessions SET revoked_at=NOW()
        WHERE user_id=${session.user_id} AND id<>${session.session_id} AND revoked_at IS NULL`;
      return json(request, env, { status:"updated", user:{id:updated[0].id,loginName:updated[0].login_name || null,displayName:updated[0].display_name,phone:updated[0].phone || ""} });
    } catch (error) {
      console.error("PROFILE_UPDATE_FAILED", { name:error?.name || "Error", code:error?.code || error?.cause?.code || "NO_CODE" });
      if (error?.code === "23505" || error?.cause?.code === "23505") return json(request, env, { error:"اسم الدخول مستخدم مسبقاً." }, 409);
      return json(request, env, { error:"تعذر تحديث بيانات الحساب." }, 503);
    }
  }


  // One-time, owner-only legacy import. The payload is a sanitized, prevalidated mapping file.
  if (request.method === "POST" && path === "/api/import/legacy-disabled") {
    const token = bearer(request);
    if (!token) return json(request, env, { error: "Authentication required" }, 401);
    const organizationId = request.headers.get("x-organization-id") || "";
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(organizationId)) return json(request, env, { error: "Invalid organizationId" }, 400);
    try {
      const tokenHash = await sha256(token);
      const actors = await sql`SELECT s.user_id,om.role FROM user_sessions s
        JOIN organization_members om ON om.user_id=s.user_id AND om.organization_id=${organizationId}
        JOIN app_users u ON u.id=s.user_id JOIN organizations o ON o.id=om.organization_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL
          AND u.disabled_at IS NULL AND om.member_status='active' AND o.deleted_at IS NULL LIMIT 1`;
      const actor = actors[0];
      if (!actor || actor.role !== "owner") return json(request, env, { error: "Owner access required" }, 403);
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).length > 5 * 1024 * 1024) return json(request, env, { error: "Import file is too large" }, 413);
      let data; try { data = JSON.parse(rawBody); } catch { return json(request, env, { error: "Invalid import JSON" }, 400); }
      if (data?.format !== "warshat-relational-import-preview-v1" || !data.legacyState || !data.organization || !data.counts ||
          !/^[a-f0-9]{64}$/i.test(String(data.sourceDigest || "")) || !/^[a-f0-9]{64}$/i.test(String(data.mappingDigest || "")))
        return json(request, env, { error: "Unsupported legacy import file" }, 400);
      const unsignedData = { ...data }; delete unsignedData.mappingDigest;
      if (await sha256Hex(JSON.stringify(unsignedData)) !== data.mappingDigest)
        return json(request, env, { error: "Import mapping digest mismatch" }, 400);
      const arrays = ["workshops","cashboxes","categories","transactions","transfers","ledgers","ledgerItems","ledgerPayments","subaccounts"];
      if (arrays.some(key => !Array.isArray(data[key]))) return json(request, env, { error: "Import file is incomplete" }, 400);
      if (data.workshops.length !== data.counts.workshops || data.cashboxes.length !== data.counts.cashboxes ||
          data.categories.length !== data.counts.categories || data.transactions.length !== data.counts.financialTransactions ||
          data.transfers.length !== data.counts.cashTransfers || data.ledgers.length !== data.counts.workshopLedgers + data.counts.externalLedgers ||
          data.ledgerItems.length !== data.counts.ledgerItems || data.ledgerPayments.length !== data.counts.ledgerPayments ||
          data.subaccounts.length !== data.counts.subaccounts)
        return json(request, env, { error: "Import counts do not match the payload" }, 400);
      const importedLogins = data.subaccounts.map(x => String(x.loginName || "").trim().toLowerCase());
      if (importedLogins.some(x => x.length < 2 || x.length > 80) || new Set(importedLogins).size !== importedLogins.length)
        return json(request, env, { error: "Imported account names are invalid or duplicated" }, 400);
      if (data.transactions.some(x => !['income','expense'].includes(x.transactionType) || !['USD','SYP'].includes(x.currency) || !Number.isFinite(Number(x.amount)) || Number(x.amount) < 0) ||
          data.transfers.some(x => !['USD','SYP'].includes(x.currency) || !Number.isFinite(Number(x.amountOut)) || !Number.isFinite(Number(x.amountIn)) || Number(x.amountOut) < 0 || Number(x.amountIn) < 0))
        return json(request, env, { error: "Invalid transaction data in import file" }, 400);
      const movementIds = [...data.transactions, ...data.transfers].map(x => String(x.legacyId)).sort();
      if (new Set(movementIds).size !== movementIds.length || await sha256Hex(movementIds.join("\n")) !== data.sourceDigest)
        return json(request, env, { error: "Import integrity check failed" }, 400);
      if (data.counts.zeroValueIncome !== data.transactions.filter(x => x.transactionType === "income" && Number(x.amount) === 0).length ||
          data.counts.zeroValueExchanges !== data.transfers.filter(x => Number(x.amountOut) === 0 && Number(x.amountIn) === 0).length)
        return json(request, env, { error: "Zero-value movement check failed" }, 400);
      const duplicates = await sql`SELECT
          EXISTS(SELECT 1 FROM legacy_import_runs WHERE organization_id=${organizationId}) AS imported,
          EXISTS(SELECT 1 FROM workshops WHERE organization_id=${organizationId}) AS has_workshops,
          EXISTS(SELECT 1 FROM legacy_cloud_documents WHERE organization_id=${organizationId}) AS has_documents`;
      if (duplicates[0]?.imported || duplicates[0]?.has_workshops || duplicates[0]?.has_documents)
        return json(request, env, { error: "This organization is not empty or has already been imported" }, 409);
      const collisions = await sql`SELECT x."loginName" FROM jsonb_to_recordset(${JSON.stringify(data.subaccounts)}::jsonb)
          AS x("loginName" text) JOIN app_users u ON lower(u.email)=lower(x."loginName") OR lower(u.login_name)=lower(x."loginName") LIMIT 1`;
      if (collisions.length) return json(request, env, { error: "An imported login name conflicts with an existing account identity" }, 409);

      const state = JSON.parse(JSON.stringify(data.legacyState));
      if (state.admin && typeof state.admin === "object") {
        delete state.admin.password; delete state.admin.recovery; delete state.admin.passwordHash;
      }
      delete state.subUsers;
      const now = Date.now();
      const docs = [
        { collectionName:"workshops_accounting_sync", documentId:"cloud_master_v8", fields:{ payload:{stringValue:JSON.stringify(state)}, updatedAt:{integerValue:String(now)} } },
        { collectionName:"workshops_accounting_sync", documentId:"cloud_backup_latest", fields:{ payload:{stringValue:JSON.stringify(state)}, updatedAt:{integerValue:String(now)} } },
        ...((state.workshops || []).map(w => ({ collectionName:"workshops_accounting_sync", documentId:`ws_doc_${w.id}`, fields:{ payload:{stringValue:JSON.stringify(w)}, updatedAt:{integerValue:String(now)} } }))),
        ...((state.deletedWorkshops || []).map(w => ({ collectionName:"workshops_accounting_sync", documentId:`trash_ws_doc_${w.id}`, fields:{ payload:{stringValue:JSON.stringify(w)}, updatedAt:{integerValue:String(now)} } }))),
      ];
      const deletedSnapshots = (state.deletedWorkshops || []).map(w => ({
        legacyId:String(w.id), snapshot:w,
        deletedAt:w.deletedAt ? (typeof w.deletedAt === 'number' ? new Date(w.deletedAt).toISOString() : String(w.deletedAt)) : null,
      }));
      const settings = data.settings || {};
      const summary = { ...data.counts, sourceDigest:data.sourceDigest, sourceFormat:data.format };
      const queries = [
        sql`UPDATE organizations SET name=${String(data.organization.name || "Warshat")},
          engineer_name=${data.organization.ownerDisplayName || null},phone=${data.organization.ownerPhone || null},
          legacy_id=COALESCE(legacy_id,${"firestore:" + organizationId}),settings=${JSON.stringify(settings)}::jsonb
          WHERE id=${organizationId}`,
        sql`UPDATE app_users SET display_name=${String(data.organization.ownerDisplayName || "Owner")},
          phone=${data.organization.ownerPhone || null} WHERE id=${actor.user_id}`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.workshops)}::jsonb) AS x(
            "legacyId" text,name text,description text,active boolean,"currencyMode" text,"sortOrder" integer,
            "companyName" text,"engineerName" text,"workshopNumber" text,deleted boolean,"deletedAt" text,"extraData" jsonb))
          INSERT INTO workshops (organization_id,legacy_id,name,description,is_active,currency_mode,sort_order,
            company_name,engineer_name,workshop_number,extra_data,deleted_at)
          SELECT ${organizationId},s."legacyId",name,description,COALESCE(active,true),
            CASE WHEN s."currencyMode" IN ('USD','SYP','DUAL') THEN s."currencyMode" ELSE 'DUAL' END,
            COALESCE(s."sortOrder",0),s."companyName",s."engineerName",s."workshopNumber",COALESCE(s."extraData",'{}'::jsonb),
            CASE WHEN s.deleted THEN COALESCE(NULLIF(s."deletedAt",'')::timestamptz,NOW()) ELSE NULL END
          FROM src s
          ON CONFLICT (organization_id,legacy_id) WHERE legacy_id IS NOT NULL DO UPDATE SET
            name=EXCLUDED.name,description=EXCLUDED.description,is_active=EXCLUDED.is_active,
            currency_mode=EXCLUDED.currency_mode,sort_order=EXCLUDED.sort_order,company_name=EXCLUDED.company_name,
            engineer_name=EXCLUDED.engineer_name,workshop_number=EXCLUDED.workshop_number,
            extra_data=EXCLUDED.extra_data,deleted_at=EXCLUDED.deleted_at`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.cashboxes)}::jsonb) AS x(
            "legacyId" text,"workshopLegacyId" text,currency text))
          INSERT INTO cashboxes (organization_id,workshop_id,currency)
          SELECT ${organizationId},w.id,s.currency FROM src s JOIN workshops w
            ON w.organization_id=${organizationId} AND w.legacy_id=s."workshopLegacyId"
          WHERE s.currency IN ('USD','SYP') ON CONFLICT (workshop_id,currency) DO NOTHING`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.categories)}::jsonb) AS x(
            "legacyId" text,"workshopLegacyId" text,name text,scope text,"sortOrder" integer))
          INSERT INTO categories (organization_id,workshop_id,name,scope,legacy_id,sort_order)
          SELECT ${organizationId},w.id,s.name,'workshop',s."legacyId",COALESCE(s."sortOrder",0)
          FROM src s JOIN workshops w ON w.organization_id=${organizationId} AND w.legacy_id=s."workshopLegacyId"
          ON CONFLICT (organization_id,legacy_id) WHERE legacy_id IS NOT NULL DO UPDATE SET
            workshop_id=EXCLUDED.workshop_id,name=EXCLUDED.name,scope=EXCLUDED.scope,sort_order=EXCLUDED.sort_order`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.transactions)}::jsonb) AS x(
            "legacyId" text,"workshopLegacyId" text,"cashboxLegacyId" text,"categoryLegacyId" text,
            "transactionType" text,amount numeric,currency text,description text,"transactionDate" text,
            "professionCategory" text,"extraData" jsonb)), mapped AS (
            SELECT s.*,w.id AS workshop_id,cb.id AS cashbox_id,c.id AS category_id
            FROM src s JOIN workshops w ON w.organization_id=${organizationId} AND w.legacy_id=s."workshopLegacyId"
            JOIN cashboxes cb ON cb.organization_id=${organizationId} AND cb.workshop_id=w.id AND cb.currency=s.currency
            LEFT JOIN categories c ON c.organization_id=${organizationId} AND c.legacy_id=s."categoryLegacyId"
          )
          INSERT INTO financial_transactions (organization_id,workshop_id,cashbox_id,category_id,transaction_type,
            amount,currency,description,transaction_date,created_by,legacy_id,profession_category,extra_data)
          SELECT ${organizationId},s.workshop_id,s.cashbox_id,s.category_id,s."transactionType",s.amount,s.currency,s.description,
            COALESCE(NULLIF(s."transactionDate",'')::timestamptz,NOW()),${actor.user_id},s."legacyId",s."professionCategory",COALESCE(s."extraData",'{}'::jsonb)
          FROM mapped s WHERE s."transactionType" IN ('income','expense') AND s.amount>=0 AND s.currency IN ('USD','SYP')
          ON CONFLICT (organization_id,legacy_id) WHERE legacy_id IS NOT NULL DO UPDATE SET
            workshop_id=EXCLUDED.workshop_id,cashbox_id=EXCLUDED.cashbox_id,category_id=EXCLUDED.category_id,
            transaction_type=EXCLUDED.transaction_type,amount=EXCLUDED.amount,currency=EXCLUDED.currency,
            description=EXCLUDED.description,transaction_date=EXCLUDED.transaction_date,
            profession_category=EXCLUDED.profession_category,extra_data=EXCLUDED.extra_data`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.transfers)}::jsonb) AS x(
            "legacyId" text,"workshopLegacyId" text,"fromCashboxLegacyId" text,"toCashboxLegacyId" text,
            "amountOut" numeric,"amountIn" numeric,currency text,description text,"transferDate" text,"extraData" jsonb)), mapped AS (
            SELECT s.*,w.id AS workshop_id,srcbox.id AS from_id,dstbox.id AS to_id
            FROM src s JOIN workshops w ON w.organization_id=${organizationId} AND w.legacy_id=s."workshopLegacyId"
            JOIN cashboxes srcbox ON srcbox.organization_id=${organizationId} AND srcbox.workshop_id=w.id AND srcbox.currency=s.currency
            JOIN cashboxes dstbox ON dstbox.organization_id=${organizationId} AND dstbox.workshop_id=w.id AND dstbox.currency=split_part(s."toCashboxLegacyId",':',2)
          )
          INSERT INTO cash_transfers (organization_id,from_cashbox_id,to_cashbox_id,amount_out,amount_in,currency,
            description,transfer_date,created_by,legacy_id,extra_data)
          SELECT ${organizationId},s.from_id,s.to_id,s."amountOut",s."amountIn",s.currency,s.description,
            COALESCE(NULLIF(s."transferDate",'')::timestamptz,NOW()),${actor.user_id},s."legacyId",COALESCE(s."extraData",'{}'::jsonb)
          FROM mapped s WHERE s."amountOut">=0 AND s."amountIn">=0 AND s.currency IN ('USD','SYP')
          ON CONFLICT (organization_id,legacy_id) WHERE legacy_id IS NOT NULL DO UPDATE SET
            from_cashbox_id=EXCLUDED.from_cashbox_id,to_cashbox_id=EXCLUDED.to_cashbox_id,
            amount_out=EXCLUDED.amount_out,amount_in=EXCLUDED.amount_in,currency=EXCLUDED.currency,
            description=EXCLUDED.description,transfer_date=EXCLUDED.transfer_date,extra_data=EXCLUDED.extra_data`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.ledgers)}::jsonb) AS x(
            "legacyId" text,"workshopLegacyId" text,scope text,"teacherName" text,phone text,"extraData" jsonb))
          INSERT INTO profession_ledgers (organization_id,workshop_id,legacy_id,teacher_name,phone,ledger_scope,extra_data)
          SELECT ${organizationId},w.id,s."legacyId",s."teacherName",s.phone,
            CASE WHEN s.scope='external' THEN 'external' ELSE 'workshop' END,COALESCE(s."extraData",'{}'::jsonb)
          FROM src s LEFT JOIN workshops w ON w.organization_id=${organizationId} AND w.legacy_id=s."workshopLegacyId"
          WHERE s.scope='external' OR w.id IS NOT NULL ON CONFLICT DO NOTHING`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.ledgerItems)}::jsonb) AS x(
            "legacyId" text,"ledgerLegacyId" text,"itemName" text,unit text,quantity numeric,"unitPrice" numeric,
            currency text,notes text,"itemDate" text,original jsonb))
          INSERT INTO profession_ledger_items (organization_id,ledger_id,legacy_id,item_name,unit,quantity,unit_price,currency,notes,item_date,extra_data)
          SELECT ${organizationId},l.id,s."legacyId",s."itemName",s.unit,s.quantity,s."unitPrice",s.currency,s.notes,
            COALESCE(NULLIF(s."itemDate",'')::timestamptz,NOW()),COALESCE(s.original,'{}'::jsonb)
          FROM src s JOIN profession_ledgers l ON l.organization_id=${organizationId} AND l.legacy_id=s."ledgerLegacyId"
          WHERE s.currency IN ('USD','SYP') ON CONFLICT DO NOTHING`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.ledgerPayments)}::jsonb) AS x(
            "legacyId" text,"ledgerLegacyId" text,amount numeric,currency text,"exchangeRate" numeric,notes text,"paymentDate" text,original jsonb))
          INSERT INTO profession_ledger_payments (organization_id,ledger_id,legacy_id,amount,currency,exchange_rate,notes,payment_date,extra_data)
          SELECT ${organizationId},l.id,s."legacyId",s.amount,s.currency,s."exchangeRate",s.notes,
            COALESCE(NULLIF(s."paymentDate",'')::timestamptz,NOW()),COALESCE(s.original,'{}'::jsonb)
          FROM src s JOIN profession_ledgers l ON l.organization_id=${organizationId} AND l.legacy_id=s."ledgerLegacyId"
          WHERE s.amount>0 AND s.currency IN ('USD','SYP') ON CONFLICT DO NOTHING`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(data.subaccounts)}::jsonb) AS x(
            "loginName" text,"displayName" text,phone text,role text,"allowedWorkshopLegacyIds" jsonb,
            "filesWorkshopLegacyIds" jsonb,permissions jsonb,"passwordResetRequired" boolean)), created AS (
            INSERT INTO app_users (email,login_name,password_hash,display_name,phone)
            SELECT NULL,s."loginName",crypt(gen_random_uuid()::text,gen_salt('bf',12)),COALESCE(s."displayName",s."loginName"),s.phone
            FROM src s ON CONFLICT (lower(login_name)) WHERE login_name IS NOT NULL DO NOTHING
            RETURNING id,login_name
          ), mapped AS (
            SELECT s.*,COALESCE(c.id,u.id) AS user_id,
              COALESCE((SELECT jsonb_agg(w.id::text) FROM workshops w WHERE w.organization_id=${organizationId}
                AND w.legacy_id IN (SELECT jsonb_array_elements_text(s."allowedWorkshopLegacyIds"))), '[]'::jsonb) AS allowed_ids,
              COALESCE((SELECT jsonb_agg(w.id::text) FROM workshops w WHERE w.organization_id=${organizationId}
                AND w.legacy_id IN (SELECT jsonb_array_elements_text(s."filesWorkshopLegacyIds"))), '[]'::jsonb) AS file_ids
            FROM src s
            LEFT JOIN created c ON lower(c.login_name)=lower(s."loginName")
            LEFT JOIN app_users u ON lower(u.login_name)=lower(s."loginName")
          )
          INSERT INTO organization_members (organization_id,user_id,role,legacy_user_id,allowed_workshops,permissions,member_status)
          SELECT ${organizationId},s.user_id,CASE WHEN s.role='manager' THEN 'manager' ELSE 'user' END,s."loginName",s.allowed_ids,
            COALESCE(s.permissions,'{}'::jsonb) || jsonb_build_object('filesWorkshops',s.file_ids),'active'
          FROM mapped s ON CONFLICT (organization_id,user_id) DO UPDATE SET
            role=EXCLUDED.role,legacy_user_id=EXCLUDED.legacy_user_id,allowed_workshops=EXCLUDED.allowed_workshops,
            permissions=EXCLUDED.permissions,member_status='active'`,
        sql`INSERT INTO organization_settings (organization_id,settings)
          VALUES (${organizationId},${JSON.stringify(settings)}::jsonb)
          ON CONFLICT (organization_id) DO UPDATE SET settings=EXCLUDED.settings,updated_at=NOW()`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(docs)}::jsonb) AS x(
            "collectionName" text,"documentId" text,fields jsonb))
          INSERT INTO legacy_cloud_documents (organization_id,collection_name,document_id,fields,created_by,updated_by)
          SELECT ${organizationId},s."collectionName",s."documentId",s.fields,${actor.user_id},${actor.user_id} FROM src s
          ON CONFLICT (organization_id,collection_name,document_id) DO UPDATE SET
            fields=EXCLUDED.fields,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,
        sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(deletedSnapshots)}::jsonb) AS x(
            "legacyId" text,snapshot jsonb,"deletedAt" text))
          INSERT INTO trash_records (organization_id,entity_type,entity_id,legacy_id,snapshot,deleted_by,deleted_at,purge_after)
          SELECT ${organizationId},'workshop',w.id,w.legacy_id,s.snapshot,${actor.user_id},
            COALESCE(NULLIF(s."deletedAt",'')::timestamptz,w.deleted_at,NOW()),
            COALESCE(NULLIF(s."deletedAt",'')::timestamptz,w.deleted_at,NOW()) + INTERVAL '30 days'
          FROM src s JOIN workshops w ON w.organization_id=${organizationId} AND w.legacy_id=s."legacyId"
          WHERE NOT EXISTS (SELECT 1 FROM trash_records t WHERE t.organization_id=${organizationId} AND t.entity_type='workshop' AND t.legacy_id=w.legacy_id)`,
        sql`INSERT INTO audit_logs (organization_id,user_id,action,table_name,record_id,details,legacy_id,legacy_payload)
          SELECT ${organizationId},${actor.user_id},'legacy_imported','organizations',${organizationId},
            ${JSON.stringify(summary)}::jsonb,'legacy_import',${JSON.stringify(settings.auditLog || [])}::jsonb
          WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE organization_id=${organizationId} AND legacy_id='legacy_import')`,
        sql`INSERT INTO legacy_import_runs (organization_id,source_digest,imported_by,summary)
          VALUES (${organizationId},${data.sourceDigest},${actor.user_id},${JSON.stringify(summary)}::jsonb)`,
      ];
      await sql.transaction(queries);
      return json(request, env, { status:"imported", summary }, 201);
    } catch (error) {
      console.error("LEGACY_IMPORT_FAILED", { name:error?.name || "Error", code:error?.code || error?.cause?.code || "NO_CODE" });
      if (error?.code === "23505" || error?.cause?.code === "23505") return json(request, env, { error:"Import identity conflict; check owner email and subaccount login names." }, 409);
      return json(request, env, { error:"Legacy import failed. No partial transaction was committed." }, 503);
    }
  }


  if (request.method === "POST" && path === "/api/drive") {
    const token = bearer(request);
    if (!token) return json(request, env, { error:"Authentication required" }, 401);
    const organizationId = request.headers.get("x-organization-id") || "";
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(organizationId)) return json(request, env, { error:"Invalid organizationId" }, 400);
    if (!env.DRIVE_BRIDGE_URL || !env.DRIVE_BRIDGE_SECRET) return json(request, env, { error:"Drive bridge is not configured" }, 503);
    try {
      const tokenHash = await sha256(token);
      const actorRows = await sql`SELECT s.user_id,om.id AS member_id,om.role,om.allowed_workshops,om.permissions
        FROM user_sessions s JOIN app_users u ON u.id=s.user_id
        JOIN organization_members om ON om.user_id=u.id AND om.organization_id=${organizationId}
        JOIN organizations o ON o.id=om.organization_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL
          AND u.disabled_at IS NULL AND om.member_status='active' AND o.deleted_at IS NULL LIMIT 1`;
      const actor = actorRows[0];
      if (!actor) return json(request, env, { error:"Organization access denied" }, 403);
      const owner = actor.role === 'owner', manager = actor.role === 'manager';
      const fullScope = owner || (manager && (!Array.isArray(actor.allowed_workshops) || actor.allowed_workshops.length === 0));
      const allowedIds = new Set(Array.isArray(actor.allowed_workshops) ? actor.allowed_workshops.map(String) : []);
      const permissions = actor.permissions || {};
      const hasWorkshop = async legacyId => {
        const rows = await sql`SELECT id,legacy_id,name,deleted_at FROM workshops WHERE organization_id=${organizationId}
          AND (legacy_id=${String(legacyId)} OR id::text=${String(legacyId)}) LIMIT 1`;
        const ws = rows[0]; return ws && (fullScope || allowedIds.has(String(ws.id))) ? ws : null;
      };
      const hasFilesWorkshop = async legacyId => {
        const ws = await hasWorkshop(legacyId); if (!ws) return null;
        if (owner || manager || !Array.isArray(permissions.filesWorkshops)) return ws;
        return permissions.filesWorkshops.map(String).includes(String(ws.id)) ? ws : null;
      };
      const can = action => owner || manager || (action === 'upload' ? permissions.filesUpload === true :
        action === 'download' ? permissions.filesView === true && permissions.filesDownload === true :
        action === 'delete' ? permissions.filesDelete === true : false);
      const callDriveRaw = async (action, payload = {}) => {
        const response = await fetch(env.DRIVE_BRIDGE_URL, {
          method:'POST', headers:{'content-type':'application/json'},
          body:JSON.stringify({ ...payload, a:action, bridgeSecret:env.DRIVE_BRIDGE_SECRET }),
        });
        const raw = await response.text();
        let result; try { result = JSON.parse(raw); } catch { throw new Error('Drive gateway returned an unreadable response'); }
        if (!response.ok || !result?.ok) throw new Error(result?.err || `Drive gateway error ${response.status}`);
        return result;
      };
      const callDrive = async (action, payload = {}) => {
        if (!['ping','chunk'].includes(action)) {
          const health = await callDriveRaw('ping');
          if (health.version !== '2.0.0') throw new Error('Drive bridge is missing or outdated. Deploy the current Code-Neon.gs first.');
        }
        return callDriveRaw(action,payload);
      };
      let cachedIndexes = null;
      const findDriveFile = async driveId => {
        const existing = await sql`SELECT r.id,r.workshop_id,r.folder_name,r.drive_file_id,r.file_name,r.mime_type,r.size_bytes,w.legacy_id,w.name AS workshop_name,w.deleted_at
          FROM drive_file_registry r JOIN workshops w ON w.id=r.workshop_id
          WHERE r.organization_id=${organizationId} AND r.drive_file_id=${driveId} AND r.deleted_at IS NULL LIMIT 1`;
        if (existing.length) return existing[0];
        if (!cachedIndexes) cachedIndexes = await sql`SELECT document_id,fields FROM legacy_cloud_documents
          WHERE organization_id=${organizationId} AND collection_name='workshops_files_store' AND document_id LIKE 'idx_%'`;
        for (const row of cachedIndexes) {
          const wsId = row.fields?.wsId?.stringValue || row.document_id.slice(4);
          const ws = await hasFilesWorkshop(wsId); if (!ws) continue;
          const payload = (() => { try { return JSON.parse(row.fields?.payload?.stringValue || '{}'); } catch { return {}; } })();
          for (const category of payload.cats || []) for (const file of category.files || []) {
            if (file.store !== 'drive' || String(file.driveId) !== String(driveId)) continue;
            const verified = await callDrive('has',{items:[{id:driveId,ws:ws.name}]});
            if (verified.map?.[driveId] !== true) continue;
            await sql`INSERT INTO drive_file_registry
              (organization_id,workshop_id,folder_name,drive_file_id,file_name,mime_type,size_bytes,created_by)
              VALUES (${organizationId},${ws.id},${ws.name},${driveId},${String(file.name || 'file')},${String(file.mime || 'application/octet-stream')},${Number(file.size) || 0},${actor.user_id})
              ON CONFLICT (organization_id,drive_file_id) DO NOTHING`;
            const registered = await sql`SELECT r.id,r.workshop_id,r.folder_name,r.drive_file_id,r.file_name,r.mime_type,r.size_bytes,w.legacy_id,w.name AS workshop_name,w.deleted_at
              FROM drive_file_registry r JOIN workshops w ON w.id=r.workshop_id
              WHERE r.organization_id=${organizationId} AND r.drive_file_id=${driveId} AND r.deleted_at IS NULL LIMIT 1`;
            if (registered.length && String(registered[0].workshop_id) === String(ws.id)) return registered[0];
          }
        }
        return null;
      };
      let body; try { body = await request.json(); } catch { return json(request, env, { error:"Invalid JSON" }, 400); }
      const action = String(body.action || '');
      if (action === 'ping') {
        if (!(owner || manager || permissions.filesView === true || permissions.filesUpload === true || permissions.filesDownload === true || permissions.filesDelete === true))
          return json(request, env, { error:"Files access permission denied" }, 403);
        const result = await callDrive('ping');
        if (result.ok !== true || result.version !== '2.0.0')
          return json(request, env, { error:'Drive bridge is missing or outdated. Deploy the current Code-Neon.gs first.' }, 503);
        return json(request, env, result);
      }
      if (action === 'init') {
        if (!can('upload')) return json(request, env, { error:"File upload permission denied" }, 403);
        const ws = await hasFilesWorkshop(body.wsId);
        if (!ws || ws.deleted_at) return json(request, env, { error:"Files access denied for this workshop" }, 403);
        const size = Number(body.size);
        if (!Number.isSafeInteger(size) || size < 0 || size > 500 * 1024 * 1024) return json(request, env, { error:"Invalid file size" }, 400);
        const result = await callDrive('init',{ws:ws.name,name:String(body.name || 'file').slice(0,180),mime:String(body.mime || 'application/octet-stream').slice(0,120),size});
        if (result.done && result.id) {
          await sql`INSERT INTO drive_file_registry (organization_id,workshop_id,folder_name,drive_file_id,file_name,mime_type,size_bytes,created_by)
            VALUES (${organizationId},${ws.id},${ws.name},${result.id},${String(result.name || body.name || 'file')},${String(result.mime || body.mime || 'application/octet-stream')},${size},${actor.user_id})
            ON CONFLICT (organization_id,drive_file_id) DO UPDATE SET deleted_at=NULL,workshop_id=EXCLUDED.workshop_id`;
          return json(request, env, {ok:true,done:true,id:result.id});
        }
        if (!result.session) return json(request, env, { error:"Drive did not create an upload session" }, 502);
        const sessions = await sql`INSERT INTO drive_upload_sessions
          (organization_id,user_id,workshop_id,folder_name,session_url,file_name,mime_type,expected_size)
          VALUES (${organizationId},${actor.user_id},${ws.id},${ws.name},${result.session},${String(body.name || 'file').slice(0,180)},
            ${String(body.mime || 'application/octet-stream').slice(0,120)},${size}) RETURNING id`;
        return json(request, env, {ok:true,done:false,sessionId:sessions[0].id});
      }
      if (action === 'chunk') {
        if (!can('upload')) return json(request, env, { error:"File upload permission denied" }, 403);
        const sessionId = String(body.sessionId || '');
        if (!uuidPattern.test(sessionId)) return json(request, env, { error:"Invalid upload session" }, 400);
        const sessions = await sql`SELECT s.id,s.session_url,s.workshop_id,s.folder_name,s.expected_size,s.uploaded_bytes,s.file_name,s.mime_type,w.legacy_id,w.name AS workshop_name
          FROM drive_upload_sessions s JOIN workshops w ON w.id=s.workshop_id
          WHERE s.id=${sessionId} AND s.organization_id=${organizationId} AND s.user_id=${actor.user_id}
            AND s.expires_at>NOW() AND s.completed_at IS NULL LIMIT 1`;
        const session = sessions[0];
        const sessionWorkshop = session ? await hasFilesWorkshop(session.legacy_id) : null;
        if (!session || !sessionWorkshop || sessionWorkshop.deleted_at) return json(request, env, { error:"Upload session expired or not permitted" }, 403);
        const start = Number(body.start), size = Number(body.size), data = String(body.data || '');
        if (!Number.isSafeInteger(start) || start < 0 || size !== Number(session.expected_size) || !data || data.length > 1400000 || !/^[A-Za-z0-9+/=]+$/.test(data))
          return json(request, env, { error:"Invalid upload chunk" }, 400);
        const byteCount = Math.floor(data.length * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
        if (byteCount < 1 || byteCount > 1024*1024 || start + byteCount > size ||
            (start !== Number(session.uploaded_bytes) && start + byteCount !== Number(session.uploaded_bytes)))
          return json(request, env, { error:"Upload chunk range is out of sequence" }, 409);
        const result = await callDrive('chunk',{session:session.session_url,start,size,mime:session.mime_type,data});
        if (result.done && result.id) {
          await sql.transaction([
            sql`UPDATE drive_upload_sessions SET uploaded_bytes=${size},completed_at=NOW(),drive_file_id=${result.id}
              WHERE id=${session.id} AND organization_id=${organizationId}`,
            sql`INSERT INTO drive_file_registry (organization_id,workshop_id,folder_name,drive_file_id,file_name,mime_type,size_bytes,created_by)
              VALUES (${organizationId},${session.workshop_id},${session.folder_name},${result.id},${session.file_name},${session.mime_type},${size},${actor.user_id})
              ON CONFLICT (organization_id,drive_file_id) DO UPDATE SET deleted_at=NULL,workshop_id=EXCLUDED.workshop_id`,
          ]);
        } else {
          await sql`UPDATE drive_upload_sessions SET uploaded_bytes=GREATEST(uploaded_bytes,${start + byteCount})
            WHERE id=${session.id} AND organization_id=${organizationId}`;
        }
        return json(request, env, {ok:true,done:result.done===true,id:result.id || null});
      }
      if (action === 'read') {
        if (!can('download')) return json(request, env, { error:"File download permission denied" }, 403);
        const file = await findDriveFile(String(body.id || ''));
        if (!file || !(await hasFilesWorkshop(file.legacy_id))) return json(request, env, { error:"File not found or not permitted" }, 404);
        const start = Number(body.start) || 0, len = Math.min(1024*1024,Math.max(1,Number(body.len)||1024*1024));
        if (!Number.isSafeInteger(start) || start < 0) return json(request, env, { error:"Invalid read range" }, 400);
        return json(request, env, await callDrive('read',{id:file.drive_file_id,ws:file.folder_name || file.workshop_name,start,len}));
      }
      if (action === 'has') {
        if (!can('download')) return json(request, env, { error:"File access permission denied" }, 403);
        const ids = Array.isArray(body.ids) ? [...new Set(body.ids.slice(0,100).map(String))] : [];
        if (!ids.length) return json(request, env, {ok:true,map:{}});
        const [registry,workshops] = await Promise.all([
          sql`SELECT r.id,r.workshop_id,r.folder_name,r.drive_file_id,r.file_name,r.mime_type,r.size_bytes,r.deleted_at,
              w.legacy_id,w.name AS workshop_name
            FROM drive_file_registry r JOIN workshops w ON w.id=r.workshop_id
            WHERE r.organization_id=${organizationId} AND r.drive_file_id=ANY(${ids})`,
          sql`SELECT id,legacy_id,name FROM workshops WHERE organization_id=${organizationId}`,
        ]);
        const workshopMap = new Map(workshops.map(w => [String(w.legacy_id),w]));
        const fileWorkshopScope = Array.isArray(permissions.filesWorkshops) && !owner && !manager
          ? new Set(permissions.filesWorkshops.map(String)) : null;
        const canAccessWorkshop = (legacyId) => {
          const ws = workshopMap.get(String(legacyId));
          if (!ws || (!fullScope && !allowedIds.has(String(ws.id))) ||
              (fileWorkshopScope && !fileWorkshopScope.has(String(ws.id)))) return null;
          return ws;
        };
        const candidates = new Map();
        for (const file of registry) {
          if (file.deleted_at) continue;
          const ws = canAccessWorkshop(file.legacy_id);
          if (ws) candidates.set(file.drive_file_id,{id:file.drive_file_id,ws:file.folder_name || ws.name,workshopId:ws.id,folderName:file.folder_name || ws.name,fileName:file.file_name,mimeType:file.mime_type,sizeBytes:Number(file.size_bytes)||0});
        }
        const registryIds = new Set(registry.map(r => r.drive_file_id));
        const missing = ids.filter(id => !registryIds.has(id) && !candidates.has(id));
        const missingSet = new Set(missing);
        if (missing.length) {
          const indexes = await sql`SELECT document_id,fields FROM legacy_cloud_documents WHERE organization_id=${organizationId}
              AND collection_name='workshops_files_store' AND document_id LIKE 'idx_%'`;
          for (const row of indexes) {
            const wsId = String(row.fields?.wsId?.stringValue || row.document_id.slice(4));
            const ws = canAccessWorkshop(wsId);
            if (!ws) continue;
            let payload = {}; try { payload = JSON.parse(row.fields?.payload?.stringValue || '{}'); } catch {}
            for (const category of payload.cats || []) for (const file of category.files || []) {
              const id = String(file.driveId || '');
              if (!id || file.store !== 'drive' || !missingSet.has(id) || candidates.has(id)) continue;
              candidates.set(id,{id,ws:ws.name,workshopId:ws.id,folderName:ws.name,fileName:String(file.name||'file'),mimeType:String(file.mime||'application/octet-stream'),sizeBytes:Number(file.size)||0});
            }
          }
        }
        const items = [...candidates.values()].map(x => ({id:x.id,ws:x.folderName || x.ws}));
        const result = items.length ? await callDrive('has',{items}) : {map:{}};
        const map = {}; for (const id of ids) map[id] = result.map?.[id] === true;
        const newlyVerified = [...candidates.values()].filter(x => result.map?.[x.id] === true && !registryIds.has(x.id));
        if (newlyVerified.length) await sql`WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(newlyVerified)}::jsonb) AS x(
            id text,ws text,"workshopId" uuid,"folderName" text,"fileName" text,"mimeType" text,"sizeBytes" bigint))
          INSERT INTO drive_file_registry (organization_id,workshop_id,folder_name,drive_file_id,file_name,mime_type,size_bytes,created_by)
          SELECT ${organizationId},s."workshopId",s."folderName",s.id,s."fileName",s."mimeType",s."sizeBytes",${actor.user_id} FROM src s
          ON CONFLICT (organization_id,drive_file_id) DO NOTHING`;
        return json(request, env, {ok:true,map});
      }
      if (action === 'del') {
        if (!can('delete')) return json(request, env, { error:"File delete permission denied" }, 403);
        const driveId = String(body.id || '');
        const file = await findDriveFile(driveId);
        if (file) {
          if (body.wsId && String(body.wsId) !== String(file.legacy_id)) return json(request, env, { error:"File workshop mismatch" }, 403);
          if (!(await hasFilesWorkshop(file.legacy_id))) return json(request, env, { error:"File not found or not permitted" }, 404);
          const deleted = await callDrive('del',{id:file.drive_file_id,ws:file.folder_name || file.workshop_name});
          if (deleted.ok !== true) return json(request, env, { error:deleted.err || 'Drive could not verify the workshop folder before deletion' }, 502);
          await sql`UPDATE drive_file_registry SET deleted_at=NOW() WHERE organization_id=${organizationId} AND drive_file_id=${file.drive_file_id}`;
          return json(request, env, {ok:true});
        }
        const legacyWs = await hasFilesWorkshop(body.wsId);
        if (!legacyWs) return json(request, env, { error:"File not found or not permitted" }, 404);
        const verified = await callDrive('has',{items:[{id:driveId,ws:legacyWs.name}]});
        if (verified.map?.[driveId] !== true) return json(request, env, { error:"File not found or not permitted" }, 404);
        const deleted = await callDrive('del',{id:driveId,ws:legacyWs.name});
        if (deleted.ok !== true) return json(request, env, { error:deleted.err || 'Drive could not verify the workshop folder before deletion' }, 502);
        return json(request, env, {ok:true});
      }
      if (action === 'copy') {
        if (!can('download') || !can('upload')) return json(request, env, { error:"File copy permission denied" }, 403);
        const source = await findDriveFile(String(body.id || ''));
        const target = await hasFilesWorkshop(body.targetWsId);
        const sourceWorkshop = source ? await hasFilesWorkshop(source.legacy_id) : null;
        if (!source || !sourceWorkshop || !target || target.deleted_at) return json(request, env, { error:"File copy scope denied" }, 403);
        const result = await callDrive('copy',{id:source.drive_file_id,wsSource:source.folder_name || source.workshop_name,wsTarget:target.name});
        await sql`INSERT INTO drive_file_registry (organization_id,workshop_id,folder_name,drive_file_id,file_name,mime_type,size_bytes,created_by)
          VALUES (${organizationId},${target.id},${target.name},${result.id},${String(result.name || source.file_name)},${String(result.mime || source.mime_type)},${Number(result.size) || source.size_bytes},${actor.user_id})
          ON CONFLICT (organization_id,drive_file_id) DO UPDATE SET deleted_at=NULL,workshop_id=EXCLUDED.workshop_id`;
        return json(request, env, {ok:true,id:result.id});
      }
      return json(request, env, { error:"Unsupported Drive action" }, 400);
    } catch (error) {
      console.error("DRIVE_BRIDGE_FAILED", { name:error?.name || "Error", code:error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error:error?.message || "Drive gateway failed" }, 502);
    }
  }

  // Firestore REST compatibility bridge. Documents are tenant-scoped and every read/write
  // is checked against the signed-in member's workshop and file permissions.
  const firestoreRoot = "/firestore/v1/projects/warshat/databases/(default)/documents";
  if (path === `${firestoreRoot}:runQuery` || path.startsWith(`${firestoreRoot}/`)) {
    const token = bearer(request);
    if (!token) return json(request, env, { error: "Authentication required" }, 401);
    const organizationId = request.headers.get("x-organization-id") || url.searchParams.get("organizationId") || "";
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(organizationId)) return json(request, env, { error: "Invalid organizationId" }, 400);
    try {
      const tokenHash = await sha256(token);
      const actorRows = await sql`SELECT s.user_id,om.id AS member_id,om.role,om.allowed_workshops,om.permissions,
          u.login_name,u.display_name,u.phone,o.name AS organization_name
        FROM user_sessions s JOIN app_users u ON u.id=s.user_id
        JOIN organization_members om ON om.user_id=u.id AND om.organization_id=${organizationId}
        JOIN organizations o ON o.id=om.organization_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.revoked_at IS NULL
          AND u.disabled_at IS NULL AND om.member_status='active' AND o.deleted_at IS NULL LIMIT 1`;
      const actor = actorRows[0];
      if (!actor) return json(request, env, { error: "Organization access denied" }, 403);
      const owner = actor.role === "owner";
      const manager = actor.role === "manager";
      const fullWorkshopScope = owner || (manager && (!Array.isArray(actor.allowed_workshops) || actor.allowed_workshops.length === 0));
      const allowedIds = new Set(Array.isArray(actor.allowed_workshops) ? actor.allowed_workshops.map(String) : []);
      const permissions = actor.permissions || {};
      const hasWorkshop = async legacyId => {
        const rows = await sql`SELECT id,legacy_id FROM workshops WHERE organization_id=${organizationId}
          AND (legacy_id=${legacyId} OR id::text=${legacyId}) LIMIT 1`;
        const ws = rows[0];
        return ws && (fullWorkshopScope || allowedIds.has(String(ws.id))) ? ws : null;
      };
      const fileScopeIds = new Set(Array.isArray(permissions.filesWorkshops) ? permissions.filesWorkshops.map(String) : []);
      const hasFilesWorkshop = async legacyId => {
        const ws = await hasWorkshop(legacyId);
        if (!ws) return null;
        if (owner || manager || !Array.isArray(permissions.filesWorkshops)) return ws;
        return fileScopeIds.has(String(ws.id)) ? ws : null;
      };
      const legacyIdsFor = async ids => {
        const clean = Array.isArray(ids) ? ids.map(String) : [];
        if (!clean.length) return [];
        const rows = await sql`SELECT id::text AS id_text,legacy_id FROM workshops
          WHERE organization_id=${organizationId} AND id = ANY(${clean}::uuid[])`;
        const map = new Map(rows.map(r => [r.id_text, r.legacy_id || r.id_text]));
        return clean.map(id => map.get(id) || id);
      };
      const parsePayload = fields => {
        const raw = fields?.payload?.stringValue;
        if (typeof raw !== "string") return null;
        try { return JSON.parse(raw); } catch { return null; }
      };
      const makeDocument = (collection, id, fields) => ({
        name: `projects/warshat/databases/(default)/documents/${collection}/${id}`,
        fields: fields || {},
      });
      const loadDocument = async (collection, id) => {
        const rows = await sql`SELECT fields,updated_at FROM legacy_cloud_documents
          WHERE organization_id=${organizationId} AND collection_name=${collection} AND document_id=${id} LIMIT 1`;
        return rows[0] || null;
      };
      const accountRows = async () => sql`SELECT om.id,om.user_id,om.role,om.allowed_workshops,om.permissions,om.legacy_user_id,
          u.login_name,u.display_name,u.phone,u.password_changed_at
        FROM organization_members om JOIN app_users u ON u.id=om.user_id
        WHERE om.organization_id=${organizationId} AND om.member_status='active' AND om.role<>'owner'
        ORDER BY CASE om.role WHEN 'manager' THEN 1 ELSE 2 END,u.display_name`;
      const projectMaster = async payload => {
        const result = payload && typeof payload === "object" ? structuredClone(payload) : {};
        if (result.admin && typeof result.admin === "object") {
          delete result.admin.password; delete result.admin.recovery; delete result.admin.passwordHash;
        }
        const rows = await accountRows();
        const visible = rows.filter(r => owner || (manager
          ? (r.user_id === actor.user_id || (r.role === 'user' && (fullWorkshopScope || (r.allowed_workshops || []).every(id => allowedIds.has(String(id))))))
          : r.user_id === actor.user_id));
        const memberIds = [...new Set(visible.flatMap(r => [
          ...(r.allowed_workshops || []), ...(Array.isArray(r.permissions?.filesWorkshops) ? r.permissions.filesWorkshops : [])
        ]))];
        const legacyByUuid = new Map();
        if (memberIds.length) {
          const maps = await sql`SELECT id::text AS id_text,legacy_id FROM workshops
            WHERE organization_id=${organizationId} AND id = ANY(${memberIds}::uuid[])`;
          for (const row of maps) legacyByUuid.set(row.id_text, row.legacy_id || row.id_text);
        }
        const asLegacy = ids => (ids || []).map(id => legacyByUuid.get(String(id)) || String(id));
        result.subUsers = visible.map(r => ({
          username:r.login_name, fullName:r.display_name || '', phone:r.phone || '',
          role:r.role === 'manager' ? 'manager' : 'sub', allowedWorkshops:asLegacy(r.allowed_workshops),
          filesWorkshops:Array.isArray(r.permissions?.filesWorkshops) ? asLegacy(r.permissions.filesWorkshops) : asLegacy(r.allowed_workshops),
          permissions:Object.fromEntries(Object.entries(r.permissions || {}).filter(([key]) => key !== 'filesWorkshops')),
          memberId:r.id, legacyUserId:r.legacy_user_id || null,passwordResetRequired:r.password_changed_at === null,
        }));
        if (!fullWorkshopScope) {
          const allowedLegacy = new Set(await legacyIdsFor([...allowedIds]));
          result.workshops = (result.workshops || []).filter(w => allowedLegacy.has(String(w.id)));
          result.deletedWorkshops = (result.deletedWorkshops || []).filter(w => allowedLegacy.has(String(w.id)));
        }
        if (!owner && !manager) {
          result.auditLog = [];
          if (!permissions.manageProfessionCats) {
            result.professionCategories = [];
            result.professionPhones = {};
            result.externalProfessionLedgers = [];
          }
        }
        return result;
      };
      const firestoreFields = async (collection, id, fields) => {
        if (collection === 'workshops_accounting_sync' && (id === 'cloud_master_v8' || id === 'cloud_backup_latest')) {
          const payload = parsePayload(fields);
          if (!payload) return fields;
          const projected = await projectMaster(payload);
          return { ...fields, payload: { stringValue: JSON.stringify(projected) } };
        }
        return fields;
      };
      const workshopIdForDocument = async (collection, id, fields) => {
        if (collection === 'workshops_accounting_sync') {
          if (id.startsWith('ws_doc_')) return id.slice('ws_doc_'.length);
          if (id.startsWith('trash_ws_doc_')) return id.slice('trash_ws_doc_'.length);
          if (id.startsWith('tx_photo_doc_')) return parsePayload(fields)?.wsId || null;
        }
        if (collection === 'workshops_files_store') {
          if (id.startsWith('idx_')) return fields?.wsId?.stringValue || id.slice(4);
          if (id.startsWith('blob_')) return fields?.wsId?.stringValue || null;
        }
        return null;
      };
      const canReadDocument = async (collection, id, fields) => {
        if (collection === 'workshops_accounting_sync') {
          if (id === 'cloud_master_v8' || id === 'cloud_backup_latest') return true;
          const wsId = await workshopIdForDocument(collection, id, fields);
          if (!wsId || !(await hasWorkshop(String(wsId)))) return false;
          return true;
        }
        if (collection === 'workshops_files_store') {
          if (id === 'config_storage') return owner;
          const wsId = await workshopIdForDocument(collection, id, fields);
          if (!wsId || !(await hasFilesWorkshop(String(wsId)))) return false;
          if (id.startsWith('blob_')) return owner || manager || (permissions.filesView === true && permissions.filesDownload === true);
          return owner || manager || permissions.filesView === true;
        }
        return owner;
      };
      const canWriteWorkshopDocument = async (collection, id, oldFields, newFields, method) => {
        if (collection === 'workshops_files_store' && id === 'config_storage') return owner;
        const wsId = await workshopIdForDocument(collection, id, newFields || oldFields);
        const ws = wsId ? await (collection === 'workshops_files_store' ? hasFilesWorkshop(String(wsId)) : hasWorkshop(String(wsId))) : null;
        if (!ws) return false;
        if (owner || manager) return true;
        if (collection === 'workshops_accounting_sync') {
          if (id.startsWith('trash_ws_doc_')) {
            if (method === 'DELETE') {
              const trashData = parsePayload(oldFields) || {};
              const deletedAt = Number(trashData.deletedAt) || 0;
              if (deletedAt > 0 && Date.now() - deletedAt >= 30 * 24 * 60 * 60 * 1000) return true;
            }
            return permissions.deleteWs === true;
          }
          if (id.startsWith('tx_photo_doc_')) return method === 'DELETE' ? permissions.deleteTx === true : permissions.addEditTx === true;
          if (!id.startsWith('ws_doc_')) return false;
          if (method === 'DELETE') return permissions.deleteWs === true;
          const newData = parsePayload(newFields) || {};
          const allowedWorkshopKeys = new Set(['id','name','description','currencyMode','active','order','companyName','engineerName','workshopNumber','categories','transactions','professionLedgers','createdAt','deletedAt','deletedBy']);
          if (Object.keys(newData).some(key => !allowedWorkshopKeys.has(key))) return false;
          let compareFields = oldFields;
          if (!compareFields) {
            const legacyId = id.slice('ws_doc_'.length);
            const trash = await loadDocument('workshops_accounting_sync', `trash_ws_doc_${legacyId}`);
            if (trash) {
              if (permissions.deleteWs !== true) return false;
              compareFields = trash.fields;
            } else {
              if (permissions.addWs !== true) return false;
              if ((newData.transactions || []).length && permissions.addEditTx !== true) return false;
              if ((newData.professionLedgers || []).length && permissions.manageProfessionCats !== true) return false;
              return true;
            }
          }
          const oldData = parsePayload(compareFields) || {};
          if (oldData.id && newData.id && String(oldData.id) !== String(newData.id)) return false;
          const oldTx = Array.isArray(oldData.transactions) ? oldData.transactions : [];
          const newTx = Array.isArray(newData.transactions) ? newData.transactions : [];
          if (JSON.stringify(oldTx) !== JSON.stringify(newTx)) {
            const oldIds = new Set(oldTx.map(x => String(x.id)));
            const newIds = new Set(newTx.map(x => String(x.id)));
            const hasDelete = [...oldIds].some(x => !newIds.has(x));
            if (permissions.addEditTx !== true || (hasDelete && permissions.deleteTx !== true)) return false;
          }
          if (JSON.stringify(oldData.categories || []) !== JSON.stringify(newData.categories || []) && permissions.manageCats !== true) return false;
          if (JSON.stringify(oldData.professionLedgers || []) !== JSON.stringify(newData.professionLedgers || []) && permissions.manageProfessionCats !== true) return false;
          for (const key of ['name','description','currencyMode','order','companyName','engineerName','workshopNumber'])
            if (oldData[key] !== newData[key] && permissions.editWs !== true) return false;
          if (oldData.active !== newData.active && permissions.toggleWs !== true) return false;
          if ((oldData.deletedAt !== newData.deletedAt || oldData.deletedBy !== newData.deletedBy) && permissions.deleteWs !== true) return false;
          return true;
        }
        if (collection === 'workshops_files_store') {
          if (id === 'config_storage') return false;
          if (id.startsWith('blob_')) return method === 'DELETE' ? permissions.filesDelete === true : permissions.filesUpload === true;
          if (id.startsWith('idx_')) {
            if (method === 'DELETE') return permissions.filesManageCats === true;
            const oldData = parsePayload(oldFields) || { cats: [] };
            const newData = parsePayload(newFields) || { cats: [] };
            const oldCats = Array.isArray(oldData.cats) ? oldData.cats : [];
            const newCats = Array.isArray(newData.cats) ? newData.cats : [];
            const oldNames = oldCats.map(x => [x.id,x.name]);
            const newNames = newCats.map(x => [x.id,x.name]);
            if (JSON.stringify(oldNames) !== JSON.stringify(newNames) && permissions.filesManageCats !== true) return false;
            if (JSON.stringify(oldCats.map(x => [x.id,x.files])) !== JSON.stringify(newCats.map(x => [x.id,x.files]))) {
              const oldFiles = new Map(oldCats.flatMap(x => (x.files || []).map(f => [String(f.id),JSON.stringify(f)])));
              const newFiles = new Map(newCats.flatMap(x => (x.files || []).map(f => [String(f.id),JSON.stringify(f)])));
              const removed = [...oldFiles.keys()].some(x => !newFiles.has(x));
              const addedOrChanged = [...newFiles.entries()].some(([id,value]) => oldFiles.get(id) !== value);
              if (removed && permissions.filesDelete !== true) return false;
              if (addedOrChanged && permissions.filesUpload !== true) return false;
            }
            return true;
          }
        }
        return false;
      };

      const tail = path.slice(firestoreRoot.length);
      if (tail === ':runQuery' && request.method === 'POST') {
        if (!(owner || manager || permissions.filesView === true)) return json(request, env, { error: 'Files access denied' }, 403);
        let body; try { body = await request.json(); } catch { return json(request, env, { error: 'Invalid JSON' }, 400); }
        const collection = body?.structuredQuery?.from?.[0]?.collectionId;
        if (collection !== 'workshops_files_store') return json(request, env, { error: 'Unsupported query' }, 400);
        const filter = body?.structuredQuery?.where?.fieldFilter;
        const requestedWorkshop = filter?.field?.fieldPath === 'wsId' && filter?.op === 'EQUAL'
          ? filter?.value?.stringValue : null;
        if (requestedWorkshop && !(await hasFilesWorkshop(String(requestedWorkshop))))
          return json(request, env, { error: 'Files access denied for this workshop' }, 403);
        const rows = await sql`SELECT document_id,fields FROM legacy_cloud_documents
          WHERE organization_id=${organizationId} AND collection_name=${collection} ORDER BY document_id`;
        const documents = [];
        for (const row of rows) {
          if (requestedWorkshop && row.fields?.wsId?.stringValue !== requestedWorkshop) continue;
          if (await canReadDocument(collection,row.document_id,row.fields)) {
            const fields = await firestoreFields(collection,row.document_id,row.fields);
            documents.push({ document: makeDocument(collection,row.document_id,fields) });
          }
        }
        return json(request, env, documents);
      }

      const parts = tail.split('/').filter(Boolean).map(decodeURIComponent);
      if (parts.length < 1 || parts.length > 2) return json(request, env, { error: 'Invalid document path' }, 400);
      const collection = parts[0];
      const documentId = parts[1] || null;
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(collection) || (documentId && (!/^[A-Za-z0-9_-]{1,500}$/.test(documentId))))
        return json(request, env, { error: 'Invalid document identifier' }, 400);

      if (!documentId && request.method === 'GET') {
        const requestedSize = Number(url.searchParams.get('pageSize') || 300);
        const pageSize = Number.isInteger(requestedSize) ? Math.min(300, Math.max(1, requestedSize)) : 300;
        const token = url.searchParams.get('pageToken') || '0';
        const offset = /^\d{1,12}$/.test(token) ? Number(token) : NaN;
        if (!Number.isSafeInteger(offset) || offset < 0) return json(request, env, { error: 'Invalid page token' }, 400);
        const rows = await sql`SELECT document_id,fields FROM legacy_cloud_documents
          WHERE organization_id=${organizationId} AND collection_name=${collection}
          ORDER BY document_id LIMIT ${pageSize + 1} OFFSET ${offset}`;
        const hasMore = rows.length > pageSize;
        const documents = [];
        for (const row of rows.slice(0, pageSize)) if (await canReadDocument(collection,row.document_id,row.fields)) {
          const fields = await firestoreFields(collection,row.document_id,row.fields);
          documents.push(makeDocument(collection,row.document_id,fields));
        }
        return json(request, env, { documents, nextPageToken: hasMore ? String(offset + pageSize) : null });
      }
      if (!documentId) return json(request, env, { error: 'Document id is required' }, 400);
      const existing = await loadDocument(collection,documentId);
      if (request.method === 'GET') {
        if (!existing || !(await canReadDocument(collection,documentId,existing.fields))) return json(request, env, { error: 'Document not found' }, 404);
        const fields = await firestoreFields(collection,documentId,existing.fields);
        return json(request, env, makeDocument(collection,documentId,fields));
      }
      if (request.method === 'PATCH') {
        let body; try { body = await request.json(); } catch { return json(request, env, { error: 'Invalid JSON' }, 400); }
        let fields = body?.fields;
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return json(request, env, { error: 'Invalid Firestore fields' }, 400);
        if (new TextEncoder().encode(JSON.stringify(fields)).length > 900 * 1024) return json(request, env, { error: 'Document too large' }, 413);
        let newWorkshopBootstrap = null;
        if (collection === 'workshops_accounting_sync' && documentId.startsWith('ws_doc_')) {
          const payload = parsePayload(fields);
          if (!payload || typeof payload !== 'object') return json(request, env, { error: 'Invalid workshop payload' }, 400);
          const legacyId = documentId.slice('ws_doc_'.length);
          const allowedWorkshopKeys = new Set(['id','name','description','currencyMode','active','order','companyName','engineerName','workshopNumber','categories','transactions','professionLedgers','createdAt','deletedAt','deletedBy']);
          if (Object.keys(payload).some(key => !allowedWorkshopKeys.has(key)) || (payload.id && String(payload.id) !== legacyId))
            return json(request, env, { error: 'Invalid workshop fields' }, 400);
          const known = await sql`SELECT id,deleted_at FROM workshops WHERE organization_id=${organizationId} AND legacy_id=${legacyId} LIMIT 1`;
          if (!known.length) {
            if (!(owner || (manager && fullWorkshopScope) || permissions.addWs === true))
              return json(request, env, { error: 'Workshop creation is not permitted' }, 403);
            if (!owner && !manager && (payload.transactions || []).length && permissions.addEditTx !== true)
              return json(request, env, { error: 'Transaction creation is not permitted' }, 403);
            if (!owner && !manager && (payload.professionLedgers || []).length && permissions.manageProfessionCats !== true)
              return json(request, env, { error: 'Profession ledger creation is not permitted' }, 403);
            newWorkshopBootstrap = { legacyId, payload };
          }
        }
        if (collection === 'workshops_accounting_sync' && (documentId === 'cloud_master_v8' || documentId === 'cloud_backup_latest')) {
          const incomingMaster = parsePayload(fields);
          if (!incomingMaster || typeof incomingMaster !== 'object') return json(request, env, { error: 'Invalid master payload' }, 400);
          if (!owner) {
            if (!(manager || permissions.manageProfessionCats === true) || !existing) return json(request, env, { status: 'ignored_non_owner_master_write' });
            const currentMaster = parsePayload(existing.fields) || {};
            for (const key of ['professionCategories','professionPhones','externalProfessionLedgers']) {
              if (incomingMaster[key] === undefined) continue;
              if (key === 'professionPhones' && (typeof incomingMaster[key] !== 'object' || Array.isArray(incomingMaster[key])))
                return json(request, env, { error: 'Invalid profession phone settings' }, 400);
              if (key !== 'professionPhones' && !Array.isArray(incomingMaster[key]))
                return json(request, env, { error: 'Invalid profession settings' }, 400);
              currentMaster[key] = incomingMaster[key];
            }
            fields = { ...existing.fields, payload: { stringValue: JSON.stringify(currentMaster) },
              updatedAt: fields.updatedAt || existing.fields.updatedAt };
          } else {
            if (incomingMaster.admin && typeof incomingMaster.admin === 'object') {
              delete incomingMaster.admin.password; delete incomingMaster.admin.recovery; delete incomingMaster.admin.passwordHash;
            }
            delete incomingMaster.subUsers;
            fields.payload = { stringValue: JSON.stringify(incomingMaster) };
          }
        } else if (!newWorkshopBootstrap && !(await canWriteWorkshopDocument(collection,documentId,existing?.fields || null,fields,'PATCH'))) {
          return json(request, env, { error: 'Permission denied for this document' }, 403);
        }
        let saved;
        if (newWorkshopBootstrap) {
          const p = newWorkshopBootstrap.payload;
          const mode = ['USD','SYP','DUAL'].includes(p.currencyMode) ? p.currencyMode : 'DUAL';
          saved = await sql`WITH inserted AS (
              INSERT INTO workshops (organization_id,legacy_id,name,description,is_active,currency_mode,sort_order,company_name,engineer_name,workshop_number)
              VALUES (${organizationId},${newWorkshopBootstrap.legacyId},${String(p.name || 'ورشة جديدة')},${String(p.description || '')},
                ${p.active !== false},${mode},${Number.isFinite(Number(p.order)) ? Number(p.order) : 0},
                ${p.companyName || null},${p.engineerName || null},${p.workshopNumber || null})
              ON CONFLICT (organization_id,legacy_id) WHERE legacy_id IS NOT NULL DO UPDATE SET
                name=EXCLUDED.name,description=EXCLUDED.description,is_active=EXCLUDED.is_active,currency_mode=EXCLUDED.currency_mode,
                sort_order=EXCLUDED.sort_order,company_name=EXCLUDED.company_name,engineer_name=EXCLUDED.engineer_name,
                workshop_number=EXCLUDED.workshop_number
              RETURNING id
            ), boxes AS (
              INSERT INTO cashboxes (organization_id,workshop_id,currency)
              SELECT ${organizationId},inserted.id,c.currency FROM inserted CROSS JOIN (VALUES ('USD'),('SYP')) AS c(currency)
              ON CONFLICT (workshop_id,currency) DO NOTHING RETURNING id
            ), member_scope AS (
              UPDATE organization_members SET allowed_workshops=CASE
                WHEN allowed_workshops @> jsonb_build_array((SELECT id::text FROM inserted)) THEN allowed_workshops
                ELSE allowed_workshops || jsonb_build_array((SELECT id::text FROM inserted)) END
              WHERE id=${actor.member_id} AND organization_id=${organizationId} AND ${!owner && !manager}
              RETURNING id
            ), saved AS (
              INSERT INTO legacy_cloud_documents (organization_id,collection_name,document_id,fields,created_by,updated_by,updated_at)
              SELECT ${organizationId},${collection},${documentId},${JSON.stringify(fields)}::jsonb,${actor.user_id},${actor.user_id},NOW()
              FROM inserted
              ON CONFLICT (organization_id,collection_name,document_id) DO UPDATE
              SET fields=EXCLUDED.fields,updated_by=EXCLUDED.updated_by,updated_at=NOW()
              RETURNING fields
            ) SELECT saved.fields,inserted.id AS workshop_id FROM saved CROSS JOIN inserted`;
          if (!owner && !manager && saved[0]?.workshop_id) allowedIds.add(String(saved[0].workshop_id));
        } else if (collection === 'workshops_accounting_sync' && documentId.startsWith('ws_doc_')) {
          const p = parsePayload(fields) || {};
          saved = await sql`WITH saved AS (
              INSERT INTO legacy_cloud_documents (organization_id,collection_name,document_id,fields,created_by,updated_by,updated_at)
              VALUES (${organizationId},${collection},${documentId},${JSON.stringify(fields)}::jsonb,${actor.user_id},${actor.user_id},NOW())
              ON CONFLICT (organization_id,collection_name,document_id) DO UPDATE
              SET fields=EXCLUDED.fields,updated_by=EXCLUDED.updated_by,updated_at=NOW()
              RETURNING fields
            ), updated AS (
              UPDATE workshops SET name=${String(p.name || 'ورشة')},description=${String(p.description || '')},
                is_active=${p.active !== false},currency_mode=${['USD','SYP','DUAL'].includes(p.currencyMode) ? p.currencyMode : 'DUAL'},
                sort_order=${Number.isFinite(Number(p.order)) ? Number(p.order) : 0},company_name=${p.companyName || null},
                engineer_name=${p.engineerName || null},workshop_number=${p.workshopNumber || null},deleted_at=NULL,updated_at=NOW()
              WHERE organization_id=${organizationId} AND legacy_id=${documentId.slice('ws_doc_'.length)} RETURNING id
            ) SELECT saved.fields FROM saved`;
        } else {
          saved = await sql`INSERT INTO legacy_cloud_documents
            (organization_id,collection_name,document_id,fields,created_by,updated_by,updated_at)
            VALUES (${organizationId},${collection},${documentId},${JSON.stringify(fields)}::jsonb,${actor.user_id},${actor.user_id},NOW())
            ON CONFLICT (organization_id,collection_name,document_id) DO UPDATE
            SET fields=EXCLUDED.fields,updated_by=EXCLUDED.updated_by,updated_at=NOW()
            RETURNING fields`;
        }
        const outputFields = await firestoreFields(collection,documentId,saved[0].fields);
        return json(request, env, makeDocument(collection,documentId,outputFields));
      }
      if (request.method === 'DELETE') {
        if (!existing) return new Response(null,{status:200,headers:cors(request,env)});
        if (collection === 'workshops_accounting_sync' && documentId === 'cloud_master_v8') return json(request, env, { error: 'Master document cannot be deleted' }, 403);
        if (!(await canWriteWorkshopDocument(collection,documentId,existing.fields,null,'DELETE'))) return json(request, env, { error: 'Permission denied for this document' }, 403);
        if (collection === 'workshops_accounting_sync' && documentId.startsWith('ws_doc_')) {
          await sql`WITH marked AS (
              UPDATE workshops SET deleted_at=COALESCE(deleted_at,NOW()),updated_at=NOW()
              WHERE organization_id=${organizationId} AND legacy_id=${documentId.slice('ws_doc_'.length)} RETURNING id
            ), deleted AS (
              DELETE FROM legacy_cloud_documents WHERE organization_id=${organizationId}
                AND collection_name=${collection} AND document_id=${documentId} RETURNING document_id
            ) SELECT marked.id FROM marked LEFT JOIN deleted ON TRUE`;
        } else {
          await sql`DELETE FROM legacy_cloud_documents WHERE organization_id=${organizationId} AND collection_name=${collection} AND document_id=${documentId}`;
        }
        return new Response(null,{status:200,headers:cors(request,env)});
      }
      return json(request, env, { error: 'Method not allowed' }, 405);
    } catch (error) {
      console.error('FIRESTORE_BRIDGE_FAILED', { name:error?.name || 'Error', code:error?.code || error?.cause?.code || 'NO_CODE' });
      return json(request, env, { error:'Document service unavailable' }, 503);
    }
  }


  // Transitional owner-only state API. It is not yet connected to the accounting UI.
  if ((request.method === "GET" || request.method === "PUT") && path === "/api/state") {
    const token = bearer(request);
    if (!token) return json(request, env, { error: "Authentication required" }, 401);
    const organizationId = url.searchParams.get("organizationId") || "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId))
      return json(request, env, { error: "Invalid organizationId" }, 400);
    try {
      const tokenHash = await sha256(token);
      const members = await sql`SELECT s.user_id, om.role, om.member_status
        FROM user_sessions s JOIN app_users u ON u.id=s.user_id
        JOIN organization_members om ON om.user_id=u.id AND om.organization_id=${organizationId}
        JOIN organizations o ON o.id=om.organization_id
        WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW()
          AND s.revoked_at IS NULL AND u.disabled_at IS NULL
          AND om.member_status='active' AND o.deleted_at IS NULL LIMIT 1`;
      const member = members[0];
      if (!member) return json(request, env, { error: "Organization access denied" }, 403);
      if (member.role !== "owner")
        return json(request, env, { error: "Full-state access is restricted to the owner until workshop-level permissions are implemented." }, 403);
      if (request.method === "GET") {
        const rows = await sql`SELECT revision, payload, updated_at FROM organization_state WHERE organization_id=${organizationId}`;
        const row = rows[0];
        return json(request, env, { revision: row?.revision || 0, payload: row?.payload || null, updatedAt: row?.updated_at || null });
      }
      let body;
      try { body = await request.json(); } catch { return json(request, env, { error: "Invalid JSON" }, 400); }
      if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0 ||
          !body.payload || typeof body.payload !== "object" || Array.isArray(body.payload))
        return json(request, env, { error: "Invalid state payload or expectedRevision" }, 400);
      const serialized = JSON.stringify(body.payload);
      if (new TextEncoder().encode(serialized).length > 4 * 1024 * 1024)
        return json(request, env, { error: "Payload too large (4 MB maximum)" }, 413);
      const saved = await sql`
        WITH updated AS (
          UPDATE organization_state
          SET revision=revision+1, payload=${serialized}::jsonb,
              updated_by=${member.user_id}, updated_at=NOW()
          WHERE organization_id=${organizationId}
            AND revision=${body.expectedRevision} AND ${body.expectedRevision}>0
          RETURNING revision, updated_at
        ), inserted AS (
          INSERT INTO organization_state (organization_id, revision, payload, updated_by, updated_at)
          SELECT ${organizationId}, 1, ${serialized}::jsonb, ${member.user_id}, NOW()
          WHERE ${body.expectedRevision}=0
            AND NOT EXISTS (SELECT 1 FROM organization_state WHERE organization_id=${organizationId})
          ON CONFLICT (organization_id) DO NOTHING
          RETURNING revision, updated_at
        )
        SELECT revision, updated_at FROM updated
        UNION ALL
        SELECT revision, updated_at FROM inserted
      `;
      if (!saved.length) return json(request, env, { error: "Revision conflict; reload before saving.", conflict: true }, 409);
      return json(request, env, { status: "saved", revision: saved[0].revision, updatedAt: saved[0].updated_at });
    } catch (error) {
      console.error("STATE_API_FAILED", { name: error?.name || "Error", code: error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error: "State service unavailable. Check that migration 002 has been applied." }, 503);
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
      console.error("LOGOUT_FAILED", { name: error?.name || "Error", code: error?.code || error?.cause?.code || "NO_CODE" });
      return json(request, env, { error: "Unable to sign out" }, 503);
    }
  }

  return json(request, env, { error: "Not found" }, 404);
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (error) {
      console.error("WORKER_UNHANDLED_ERROR", { name: error?.name || "Error", code: error?.code || error?.cause?.code || "NO_CODE" });
      return response({ error: "Internal server error" }, 500);
    }
  },
};
