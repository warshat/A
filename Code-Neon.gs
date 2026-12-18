/*
 * Google Apps Script — Drive gateway for the Neon Worker.
 * Deploy as Web App: Execute as Me; access: Anyone.
 * Set Script Property BRIDGE_SECRET to the same long random value stored as
 * the Cloudflare Worker secret DRIVE_BRIDGE_SECRET. Never put it in the HTML.
 */
const FOLDER = 'WorkshopsFiles';
const CHUNK = 1024 * 1024;

function doGet() {
  return out_({ ok:true, message:'Drive bridge endpoint active' });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents || '{}';
    const q = JSON.parse(raw);
    const expected = PropertiesService.getScriptProperties().getProperty('BRIDGE_SECRET') || '';
    if (!expected || !safeEqual_(String(q.bridgeSecret || ''), expected))
      return out_({ ok:false, err:'غير مصرح' });
    switch (q.a) {
      case 'ping':  return out_({ ok:true, version:'2.0.0', folder:root_().getName() });
      case 'init':  return init_(q);
      case 'chunk': return chunk_(q);
      case 'read':  return read_(q);
      case 'copy':  return copy_(q);
      case 'has':   return has_(q);
      case 'del':   return del_(q);
      default: return out_({ ok:false, err:'أمر غير معروف' });
    }
  } catch (err) {
    return out_({ ok:false, err:String(err && err.message ? err.message : err) });
  }
}

function safeEqual_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function out_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
function tok_() { return 'Bearer ' + ScriptApp.getOAuthToken(); }

function root_() {
  const it = DriveApp.getFoldersByName(FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER);
}
function sub_(name) {
  const root = root_();
  const safe = String(name || 'عام').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'عام';
  const it = root.getFoldersByName(safe);
  return it.hasNext() ? it.next() : root.createFolder(safe);
}
function inRoot_(file) {
  const rootId = root_().getId();
  let current = [], it = file.getParents();
  while (it.hasNext()) current.push(it.next());
  for (let depth = 0; depth < 5 && current.length; depth++) {
    const next = [];
    for (const folder of current) {
      if (folder.getId() === rootId) return true;
      const parents = folder.getParents();
      while (parents.hasNext()) next.push(parents.next());
    }
    current = next;
  }
  return false;
}
function inSubFolder_(file, workshopName) {
  const root = root_();
  const safe = String(workshopName || 'عام').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'عام';
  const folders = root.getFoldersByName(safe);
  if (!folders.hasNext()) return false;
  const targetId = folders.next().getId();
  const parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === targetId) return true;
  return false;
}

function init_(q) {
  const size = Number(q.size);
  if (!Number.isSafeInteger(size) || size < 0 || size > 500 * 1024 * 1024)
    return out_({ ok:false, err:'حجم الملف غير صالح أو أكبر من 500MB' });
  const name = String(q.name || 'file').slice(0, 180);
  const mime = String(q.mime || 'application/octet-stream').slice(0, 120);
  const folder = sub_(q.ws);
  if (size === 0) {
    const file = folder.createFile(Utilities.newBlob('', mime, name));
    return out_({ ok:true, done:true, id:file.getId(), size:0, name:name, mime:mime });
  }
  const response = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
    method:'post', contentType:'application/json; charset=UTF-8', muteHttpExceptions:true,
    headers:{ Authorization:tok_(), 'X-Upload-Content-Type':mime, 'X-Upload-Content-Length':String(size) },
    payload:JSON.stringify({ name:name, parents:[folder.getId()] })
  });
  if (response.getResponseCode() !== 200)
    return out_({ ok:false, err:'Drive init ' + response.getResponseCode() + ': ' + response.getContentText().slice(0,180) });
  const headers = response.getAllHeaders();
  const session = headers.Location || headers.location || '';
  if (!/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?/.test(session))
    return out_({ ok:false, err:'لم يرجع Drive رابط جلسة صالحاً' });
  return out_({ ok:true, done:false, session:session, size:size, name:name, mime:mime });
}

function chunk_(q) {
  const session = String(q.session || '');
  if (!/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?/.test(session))
    return out_({ ok:false, err:'جلسة رفع غير صالحة' });
  const bytes = Utilities.base64Decode(String(q.data || ''));
  const start = Number(q.start), size = Number(q.size);
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(size) || size <= 0 ||
      !bytes.length || bytes.length > CHUNK || start + bytes.length > size)
    return out_({ ok:false, err:'دفعة الرفع غير صالحة' });
  const end = start + bytes.length - 1;
  const response = UrlFetchApp.fetch(session, {
    method:'put', contentType:String(q.mime || 'application/octet-stream'), payload:bytes,
    muteHttpExceptions:true, followRedirects:false,
    headers:{ Authorization:tok_(), 'Content-Range':'bytes ' + start + '-' + end + '/' + size }
  });
  const code = response.getResponseCode();
  if (code === 308) {
    const headers = response.getAllHeaders();
    const range = String(headers.Range || headers.range || '');
    // Drive omits Range when it has not persisted any bytes; in that case restart at byte 0.
    const match = range ? range.match(/^bytes=0-(\d+)$/i) : null;
    if (range && !match) return out_({ ok:false, err:'Drive returned an invalid upload range' });
    const nextStart = match ? Number(match[1]) + 1 : 0;
    if (!Number.isSafeInteger(nextStart) || nextStart < 0 || nextStart > size)
      return out_({ ok:false, err:'Drive returned an invalid upload range' });
    return out_({ ok:true, done:false, nextStart:nextStart });
  }
  if (code === 200 || code === 201) {
    const result = JSON.parse(response.getContentText() || '{}');
    if (!result.id) return out_({ ok:false, err:'لم يرجع Drive معرّف الملف' });
    return out_({ ok:true, done:true, id:result.id, nextStart:size });
  }
  return out_({ ok:false, err:'Drive upload ' + code + ': ' + response.getContentText().slice(0,180) });
}

function read_(q) {
  const file = DriveApp.getFileById(String(q.id || ''));
  if (file.isTrashed() || !inSubFolder_(file,q.ws)) return out_({ ok:false, err:'الملف غير موجود ضمن مجلد الورشة' });
  const size = file.getSize();
  const start = Math.max(0, Number(q.start) || 0);
  const len = Math.min(CHUNK, Math.max(1, Number(q.len) || CHUNK));
  const meta = { ok:true, size:size, mime:file.getMimeType(), name:file.getName() };
  if (size === 0 || start >= size) { meta.data = ''; return out_(meta); }
  const end = Math.min(size - 1, start + len - 1);
  const response = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(q.id) + '?alt=media', {
    headers:{ Authorization:tok_(), Range:'bytes=' + start + '-' + end }, muteHttpExceptions:true
  });
  const code = response.getResponseCode();
  if (code !== 200 && code !== 206) return out_({ ok:false, err:'Drive read ' + code });
  let bytes = response.getContent();
  if (code === 200) bytes = bytes.slice(start, end + 1);
  meta.data = Utilities.base64Encode(bytes);
  return out_(meta);
}

function copy_(q) {
  const file = DriveApp.getFileById(String(q.id || ''));
  if (file.isTrashed() || !inSubFolder_(file,q.wsSource)) return out_({ ok:false, err:'الملف غير موجود ضمن مجلد الورشة المصدر' });
  const copy = file.makeCopy(file.getName(), sub_(q.wsTarget));
  return out_({ ok:true, id:copy.getId(), name:copy.getName(), size:copy.getSize(), mime:copy.getMimeType() });
}
function has_(q) {
  const map = {};
  (Array.isArray(q.items) ? q.items.slice(0,500) : []).forEach(function(item) {
    const id = String(item.id || '');
    try { const file = DriveApp.getFileById(id); map[id] = !file.isTrashed() && inSubFolder_(file,item.ws); }
    catch (e) { map[id] = false; }
  });
  return out_({ ok:true, map:map });
}
function del_(q) {
  try {
    const file = DriveApp.getFileById(String(q.id || ''));
    if (file.isTrashed()) return out_({ ok:true, alreadyTrashed:true });
    if (!inSubFolder_(file,q.ws)) return out_({ ok:false, err:'الملف لا ينتمي إلى مجلد الورشة المحدد' });
    file.setTrashed(true);
    return out_({ ok:true });
  } catch (e) { return out_({ ok:false, err:String(e && e.message || e) }); }
}
