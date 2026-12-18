// Neon authentication and organization API client for the Warshat web app.
// Session tokens live in sessionStorage only; passwords are never persisted.
export function createNeonClient({ apiBase, fetchImpl = fetch, storage = globalThis.sessionStorage } = {}) {
  const base = String(apiBase || '').replace(/\/+$/, '');
  if (!base) throw new Error('API base URL is required');
  const TOKEN_KEY = 'warshat.neon.session';
  const ORG_KEY = 'warshat.neon.organization';
  let token = safeGet(TOKEN_KEY);
  let currentUser = null;
  let organizations = [];
  let selectedOrganizationId = safeGet(ORG_KEY);

  function safeGet(key) { try { return storage?.getItem(key) || ''; } catch { return ''; } }
  function safeSet(key, value) { try { if (value) storage?.setItem(key, value); else storage?.removeItem(key); } catch { /* storage may be unavailable */ } }
  function setToken(value) { token = value || ''; safeSet(TOKEN_KEY, token); }
  function setOrganization(value) { selectedOrganizationId = value || ''; safeSet(ORG_KEY, selectedOrganizationId); }

  async function fetchRaw(path, init = {}, { auth = true } = {}) {
    const headers = new Headers(init.headers || {});
    if (!headers.has('accept')) headers.set('accept','application/json');
    if (init.body !== undefined && !headers.has('content-type')) headers.set('content-type','application/json');
    if (auth && token) headers.set('authorization',`Bearer ${token}`);
    if (auth && selectedOrganizationId) headers.set('x-organization-id',selectedOrganizationId);
    try {
      const response = await fetchImpl(`${base}${path}`, { ...init, headers, cache:'no-store', credentials:'omit' });
      if (response.status === 401 && auth) { setToken(''); currentUser = null; organizations = []; setOrganization(''); }
      return response;
    } catch {
      throw new Error('تعذر الاتصال بالخادم. تحقق من الاتصال وحاول مجدداً.');
    }
  }

  async function request(path, { method = 'GET', body, auth = true } = {}) {
    const response = await fetchRaw(path, {
      method,
      ...(body !== undefined ? { body:JSON.stringify(body), headers:{'content-type':'application/json'} } : {}),
    }, { auth });
    let data = {};
    try { data = await response.json(); } catch { /* handled below */ }
    if (response.status === 401 && auth) {
      setToken(''); currentUser = null; organizations = []; setOrganization('');
    }
    if (!response.ok) throw new Error(data.error || `فشل الطلب (${response.status}).`);
    return data;
  }

  async function login(identifier, password) {
    const name = String(identifier || '').trim();
    const pass = String(password || '');
    if (!name || !pass) throw new Error('أدخل اسم الدخول أو البريد الإلكتروني وكلمة المرور.');
    const data = await request('/api/auth/login', { method: 'POST', body: { identifier: name, password: pass }, auth: false });
    if (!data.token || !data.user?.id) throw new Error('استجابة تسجيل الدخول غير مكتملة.');
    setToken(data.token);
    currentUser = data.user;
    const me = await refreshMe();
    if (!me.organizations.length) {
      await logout();
      throw new Error('هذا الحساب غير مرتبط بشركة فعّالة.');
    }
    if (!me.organizations.some(org => org.organization_id === selectedOrganizationId)) {
      setOrganization(me.organizations.length === 1 ? me.organizations[0].organization_id : '');
    }
    return snapshot();
  }

  async function refreshMe() {
    if (!token) throw new Error('يلزم تسجيل الدخول أولاً.');
    const data = await request('/api/auth/me');
    currentUser = data.user || null;
    organizations = Array.isArray(data.organizations) ? data.organizations : [];
    if (selectedOrganizationId && !organizations.some(x => x.organization_id === selectedOrganizationId)) setOrganization('');
    if (!selectedOrganizationId && organizations.length === 1) setOrganization(organizations[0].organization_id);
    return snapshot();
  }

  async function logout() {
    const oldToken = token;
    try {
      if (oldToken) await request('/api/auth/logout', { method: 'POST' });
    } finally {
      setToken(''); setOrganization(''); currentUser = null; organizations = [];
    }
  }

  function selectOrganization(id) {
    if (!organizations.some(x => x.organization_id === id)) throw new Error('الشركة المحددة غير متاحة لهذا الحساب.');
    setOrganization(id);
    return selectedOrganization();
  }
  function selectedOrganization() { return organizations.find(x => x.organization_id === selectedOrganizationId) || null; }
  function snapshot() {
    return Object.freeze({ user: currentUser, organizations: [...organizations], organization: selectedOrganization(), tokenPresent: Boolean(token) });
  }
  function legacyContext() {
    const org = selectedOrganization();
    if (!currentUser || !org) return null;
    const role = org.role === 'owner' ? 'admin' : org.role === 'manager' ? 'manager' : 'sub';
    const fullScope = org.role === 'owner' || (org.role === 'manager' && (!Array.isArray(org.allowed_workshops) || org.allowed_workshops.length === 0));
    return Object.freeze({
      id: currentUser.id, organizationId: org.organization_id, memberId: org.member_id,
      role, username: currentUser.loginName || currentUser.email,
      fullName: currentUser.displayName || '', phone: currentUser.phone || '',
      companyName: org.organization_name || '',
      allowedWorkshops: fullScope ? 'ALL' : (org.allowed_workshop_legacy_ids || []),
      permissions: org.role === 'owner' || org.role === 'manager' ? null : { ...(org.permissions || {}), filesWorkshops: org.files_workshop_legacy_ids ?? null },
      legacyUserId: org.legacy_user_id || null,
      hasRecoveryCode: currentUser.hasRecoveryCode === true,
      passwordResetRequired: currentUser.passwordResetRequired === true,
    });
  }
  function requireOrganization() {
    const org = selectedOrganization();
    if (!token || !org) throw new Error('سجّل الدخول واختر الشركة أولاً.');
    return org.organization_id;
  }
  async function api(path, options = {}) { return request(path, options); }
  function importLegacy(preview) {
    requireOrganization();
    return api('/api/import/legacy', { method:'POST', body:preview });
  }
  function verifyPassword(password) { return api('/api/auth/verify', { method:'POST', body:{password} }); }
  function createRecoveryCode(currentPassword) { requireOrganization(); return api('/api/auth/recovery-code', { method:'POST', body:{currentPassword} }); }
  async function recoverAccount(identifier,recoveryCode,newPassword) {
    const result = await api('/api/auth/recover', { method:'POST', auth:false, body:{identifier,recoveryCode,newPassword} });
    setToken(''); setOrganization(''); currentUser = null; organizations = [];
    return result;
  }
  async function updateProfile(data) {
    requireOrganization();
    const result = await api('/api/auth/profile', { method:'PATCH', body:data });
    await refreshMe();
    return result;
  }
  function members() {
    return Object.freeze({
      list: () => api(`/api/orgs/${encodeURIComponent(requireOrganization())}/members`),
      create: data => api(`/api/orgs/${encodeURIComponent(requireOrganization())}/members`, { method: 'POST', body: data }),
      update: (id, data) => api(`/api/orgs/${encodeURIComponent(requireOrganization())}/members/${encodeURIComponent(id)}`, { method: 'PATCH', body: data }),
      disable: id => api(`/api/orgs/${encodeURIComponent(requireOrganization())}/members/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    });
  }
  function legacyMembers() {
    const client = members();
    const mapMember = item => {
      const permissions = { ...(item.permissions || {}) };
      delete permissions.filesWorkshops;
      return {
        memberId: item.id, username: item.username, fullName: item.displayName || '', phone: item.phone || '',
        role: item.role === 'manager' ? 'manager' : 'sub', allowedWorkshops: item.allowedWorkshops || [],
        filesWorkshops: item.filesWorkshops ?? null, permissions, legacyUserId: item.legacyUserId || null,
        status: item.status || 'active', passwordResetRequired: item.passwordResetRequired === true,
      };
    };
    return Object.freeze({
      list: async () => { const result = await client.list(); return (result.members || []).map(mapMember); },
      create: data => client.create({ username:data.username, displayName:data.fullName || data.displayName || data.username,
        phone:data.phone || '', password:data.password, role:data.role || 'sub', allowedWorkshops:data.allowedWorkshops || [],
        filesWorkshops:data.filesWorkshops ?? null, permissions:data.permissions || {} }),
      update: (id, data) => client.update(id, { username:data.username, displayName:data.fullName || data.displayName,
        phone:data.phone, ...(data.password ? { password:data.password } : {}), role:data.role,
        allowedWorkshops:data.allowedWorkshops, filesWorkshops:data.filesWorkshops, permissions:data.permissions }),
      disable: id => client.disable(id),
    });
  }

  return Object.freeze({ login, refreshMe, logout, selectOrganization, selectedOrganization, snapshot, legacyContext, api, fetchRaw, importLegacy, verifyPassword, createRecoveryCode, recoverAccount, updateProfile, members, legacyMembers,
    getToken: () => token, getOrganizationId: () => selectedOrganizationId, isAuthenticated: () => Boolean(token) });
}
