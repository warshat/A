// Browser adapter for the Neon-backed organization member API.
// No password or password hash is persisted by this module.
export function createNeonMembersClient({ apiBase, getToken, getOrganizationId, fetchImpl = fetch }) {
  const base = String(apiBase || "").replace(/\/+$/, "");
  if (!base) throw new Error("API base URL is required");
  async function request(method, memberId, payload) {
    const token = typeof getToken === "function" ? getToken() : "";
    const organizationId = typeof getOrganizationId === "function" ? getOrganizationId() : "";
    if (!token || !organizationId) throw new Error("يلزم تسجيل الدخول واختيار الشركة أولاً.");
    const url = `${base}/api/orgs/${encodeURIComponent(organizationId)}/members${memberId ? `/${encodeURIComponent(memberId)}` : ""}`;
    const response = await fetchImpl(url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(payload ? { "content-type": "application/json" } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      cache: "no-store",
    });
    let result = {};
    try { result = await response.json(); } catch { /* handled below */ }
    if (!response.ok) throw new Error(result.error || `تعذر تنفيذ الطلب (${response.status}).`);
    return result;
  }
  return Object.freeze({
    list: () => request("GET"),
    create: data => request("POST", null, data),
    update: (id, data) => request("PATCH", id, data),
    disable: id => request("DELETE", id),
  });
}
