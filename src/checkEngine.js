const fs = require("fs");
const path = require("path");
const { globMatch, matchesGlobs } = require("./globUtils");
const { getSecurityAllowlist, shouldFlagGlobalIpLiteral } = require("./securityAllowlist");
const { maskInactiveCodeRegions } = require("./inactiveCodeMask");
const { collectOutboundContacts, summarizeOutboundContacts } = require("./outboundMap");

const TEXT_EXT = new Set([
  ".py", ".js", ".ts", ".tsx", ".json", ".yaml", ".yml", ".toml", ".md", ".html", ".css", ".env", ".txt",
]);
const SKIP_DIRS = new Set([
  ".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build",
  ".cursor", "agent-transcripts",
]);

const IP_RE = /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g;
const IPV6_RE = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b/gi;

function loadBundledRules() {
  const p = path.join(__dirname, "..", "resources", "security.rules.json");
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

/**
 * @returns {{ files: Array<{full:string,rel:string}>, truncated: boolean }}
 */
function walkFiles(root, maxFiles = 500) {
  const out = [];
  let truncated = false;
  function walk(dir) {
    if (truncated) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (truncated) return;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name)) continue;
        if (out.length >= maxFiles) {
          truncated = true;
          return;
        }
        walk(full);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (TEXT_EXT.has(ext) || ent.name === ".env") {
          if (out.length >= maxFiles) {
            truncated = true;
            return;
          }
          out.push({ full, rel: path.relative(root, full).replace(/\\/g, "/") });
        }
      }
    }
  }
  walk(root);
  return { files: out, truncated };
}

function filterRules(bundle, { enableIpLiteral, enableSecretRules }) {
  return (bundle.rules || []).filter((rule) => {
    if (rule.group === "ip") return enableIpLiteral !== false;
    if (rule.group === "secret") return enableSecretRules === true;
    if (rule.custom === "ip_literal" || rule.id === "sec.ip_literal") return enableIpLiteral !== false;
    return enableSecretRules === true;
  });
}

function scanSecurityText(rel, text, rules, allow, options = {}) {
  const findings = [];
  const originalLines = String(text || "").split(/\r?\n/);
  const masked = maskInactiveCodeRegions(text, rel, options);
  const lines = masked.split(/\r?\n/);

  for (const rule of rules) {
    if (rule.enabled === false) continue;
    if (!matchesGlobs(rel, rule.globs, rule.excludeGlobs)) continue;

    if (rule.kind === "regex" && rule.pattern) {
      let re;
      try {
        re = new RegExp(rule.pattern, "gm");
      } catch {
        continue;
      }
      for (let i = 0; i < lines.length; i++) {
        if (re.test(lines[i])) {
          findings.push({
            ruleId: rule.id,
            severity: rule.severity || "warn",
            message: rule.message,
            file: rel,
            line: i + 1,
            snippet: (originalLines[i] || "").trim().slice(0, 160),
          });
          re.lastIndex = 0;
        }
      }
    } else if (rule.kind === "custom" && rule.custom === "ip_literal") {
      for (let i = 0; i < lines.length; i++) {
        const scanLine = lines[i];
        const ipv4 = scanLine.match(IP_RE) || [];
        const ipv6 = scanLine.match(IPV6_RE) || [];
        for (const ip of [...ipv4, ...ipv6]) {
          if (!shouldFlagGlobalIpLiteral(ip, allow)) continue;
          findings.push({
            ruleId: rule.id,
            severity: rule.severity || "error",
            message: rule.message,
            file: rel,
            line: i + 1,
            snippet: (originalLines[i] || "").trim().slice(0, 160),
            matchedIp: ip,
          });
        }
      }
    }
  }
  return findings;
}

/**
 * @param {string} workspaceRoot
 * @param {{
 *   enableIpLiteral?: boolean,
 *   enableSecretRules?: boolean,
 *   includeInactiveRegions?: boolean,
 *   maxFiles?: number,
 *   userIpAllowlist?: string[],
 *   collectOutbound?: boolean,
 * }} [settings]
 */
function runWorkspaceCheck(workspaceRoot, settings = {}) {
  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) {
    return {
      findings: [],
      errors: [],
      warns: [],
      contacts: [],
      outboundSummary: { total: 0, byKind: { ip: 0, url: 0, port: 0, http_call: 0 } },
      fileCount: 0,
      ruleCount: 0,
      truncated: false,
      online: false,
      error: "workspace_missing",
    };
  }

  const bundle = loadBundledRules();
  const allow = getSecurityAllowlist(bundle, {
    userIpAllowlist: settings.userIpAllowlist || [],
  });
  const rules = filterRules(bundle, {
    enableIpLiteral: settings.enableIpLiteral !== false,
    enableSecretRules: settings.enableSecretRules === true,
  });
  const maxFiles = Number(settings.maxFiles) > 0 ? Number(settings.maxFiles) : 500;
  const includeInactiveRegions = settings.includeInactiveRegions === true;
  const collectOutbound = settings.collectOutbound !== false;
  const { files, truncated } = walkFiles(workspaceRoot, maxFiles);
  const findings = [];
  const contacts = [];

  for (const { full, rel } of files) {
    let text;
    try {
      text = fs.readFileSync(full, "utf8");
    } catch {
      continue;
    }
    findings.push(
      ...scanSecurityText(rel, text, rules, allow, { includeInactiveRegions })
    );
    if (collectOutbound) {
      contacts.push(
        ...collectOutboundContacts(rel, text, { includeInactiveRegions })
      );
    }
  }

  const errors = findings.filter((f) => f.severity === "error");
  const warns = findings.filter((f) => f.severity !== "error");
  return {
    findings,
    errors,
    warns,
    contacts,
    outboundSummary: summarizeOutboundContacts(contacts),
    fileCount: files.length,
    ruleCount: rules.length,
    truncated,
    online: false,
  };
}

module.exports = {
  loadBundledRules,
  filterRules,
  scanSecurityText,
  runWorkspaceCheck,
  walkFiles,
  globMatch,
};
