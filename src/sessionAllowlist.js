/**
 * セッション限定の一時許可（VS Code / Cursor 再起動で消える）。
 * 永続化しない。
 */

/** @type {Set<string>} */
const temporaryIps = new Set();

function normalizeIp(ip) {
  return String(ip || "").trim().toLowerCase();
}

function addTemporaryIp(ip) {
  const key = normalizeIp(ip);
  if (!key) return false;
  temporaryIps.add(key);
  return true;
}

function addTemporaryIps(ips) {
  let n = 0;
  for (const ip of ips || []) {
    if (addTemporaryIp(ip)) n += 1;
  }
  return n;
}

function removeTemporaryIp(ip) {
  return temporaryIps.delete(normalizeIp(ip));
}

function clearTemporaryIps() {
  temporaryIps.clear();
}

function listTemporaryIps() {
  return [...temporaryIps].sort();
}

function isTemporarilyAllowed(ip) {
  return temporaryIps.has(normalizeIp(ip));
}

module.exports = {
  addTemporaryIp,
  addTemporaryIps,
  removeTemporaryIp,
  clearTemporaryIps,
  listTemporaryIps,
  isTemporarilyAllowed,
  normalizeIp,
};
