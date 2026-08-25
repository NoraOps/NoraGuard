/**
 * 外向き接点マップ: IP / URL / HTTP クライアント呼び出しを収集（オフライン）。
 */

const { maskInactiveCodeRegions } = require("./inactiveCodeMask");

const IP_RE = /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g;
const URL_RE = /\bhttps?:\/\/[^\s'"`,;)>\]]+/gi;
const PORT_HOST_RE = /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?):(\d{2,5})\b/g;
const CALL_PATTERNS = [
  { kind: "http_call", re: /\bfetch\s*\(/g, label: "fetch(" },
  { kind: "http_call", re: /\baxios\.(?:get|post|put|patch|delete|request)\s*\(/gi, label: "axios" },
  { kind: "http_call", re: /\brequests\.(?:get|post|put|patch|delete|head|request)\s*\(/gi, label: "requests" },
  { kind: "http_call", re: /\bhttp\.(?:get|request|requestAsync)\s*\(/g, label: "http" },
  { kind: "http_call", re: /\burllib\.request\.(?:urlopen|Request)\s*\(/g, label: "urllib" },
  { kind: "http_call", re: /\bhttpx\.(?:get|post|put|patch|delete|request)\s*\(/gi, label: "httpx" },
];

/**
 * @param {string} rel
 * @param {string} text
 * @param {{ includeInactiveRegions?: boolean }} [options]
 */
function collectOutboundContacts(rel, text, options = {}) {
  /** @type {Array<{kind:string,value:string,file:string,line:number,snippet:string,label?:string}>} */
  const contacts = [];
  const originalLines = String(text || "").split(/\r?\n/);
  const masked = maskInactiveCodeRegions(text, rel, options);
  const lines = masked.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const scanLine = lines[i];
    const snippet = (originalLines[i] || "").trim().slice(0, 160);
    const lineNo = i + 1;

    IP_RE.lastIndex = 0;
    let m;
    while ((m = IP_RE.exec(scanLine)) !== null) {
      contacts.push({
        kind: "ip",
        value: m[0],
        file: rel,
        line: lineNo,
        snippet,
      });
    }

    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(scanLine)) !== null) {
      let url = m[0];
      // trim trailing punctuation leftovers
      url = url.replace(/[.,;:]+$/, "");
      contacts.push({
        kind: "url",
        value: url,
        file: rel,
        line: lineNo,
        snippet,
      });
    }

    PORT_HOST_RE.lastIndex = 0;
    while ((m = PORT_HOST_RE.exec(scanLine)) !== null) {
      contacts.push({
        kind: "port",
        value: `${m[0]}`,
        file: rel,
        line: lineNo,
        snippet,
        label: `port ${m[1]}`,
      });
    }

    for (const pat of CALL_PATTERNS) {
      pat.re.lastIndex = 0;
      if (pat.re.test(scanLine)) {
        contacts.push({
          kind: "http_call",
          value: pat.label,
          file: rel,
          line: lineNo,
          snippet,
          label: pat.label,
        });
      }
    }
  }

  return contacts;
}

/**
 * @param {Array<{kind:string,value:string,file:string,line:number,snippet:string,label?:string}>} contacts
 */
function summarizeOutboundContacts(contacts) {
  const byKind = { ip: 0, url: 0, port: 0, http_call: 0 };
  for (const c of contacts) {
    if (byKind[c.kind] != null) byKind[c.kind] += 1;
  }
  return {
    total: contacts.length,
    byKind,
  };
}

module.exports = {
  collectOutboundContacts,
  summarizeOutboundContacts,
};
