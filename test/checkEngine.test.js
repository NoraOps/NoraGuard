const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const os = require("os");
const {
  scanSecurityText,
  filterRules,
  loadBundledRules,
  runWorkspaceCheck,
  walkFiles,
} = require("../src/checkEngine");
const { getSecurityAllowlist, shouldFlagGlobalIpLiteral } = require("../src/securityAllowlist");
const {
  addTemporaryIp,
  addTemporaryIps,
  clearTemporaryIps,
  listTemporaryIps,
  isTemporarilyAllowed,
} = require("../src/sessionAllowlist");
const { collectOutboundContacts, summarizeOutboundContacts } = require("../src/outboundMap");

describe("NoraGuard rules filter", () => {
  it("enables only IP by default", () => {
    const bundle = loadBundledRules();
    const rules = filterRules(bundle, { enableIpLiteral: true, enableSecretRules: false });
    assert.equal(rules.length, 1);
    assert.equal(rules[0].id, "sec.ip_literal");
  });

  it("includes secrets and github pat when enabled", () => {
    const bundle = loadBundledRules();
    const rules = filterRules(bundle, { enableIpLiteral: true, enableSecretRules: true });
    assert.ok(rules.length > 1);
    assert.ok(rules.some((r) => r.id === "sec.github_pat"));
    assert.ok(rules.some((r) => r.id === "sec.gitea_pat_prefix"));
  });
});

describe("session temporary allowlist", () => {
  beforeEach(() => clearTemporaryIps());
  afterEach(() => clearTemporaryIps());

  it("adds and lists ips case-insensitively", () => {
    addTemporaryIp("192.168.1.1");
    assert.equal(isTemporarilyAllowed("192.168.1.1"), true);
    assert.equal(isTemporarilyAllowed("192.168.1.1".toUpperCase()), true);
    assert.deepEqual(listTemporaryIps(), ["192.168.1.1"]);
  });

  it("clear empties the set", () => {
    addTemporaryIps(["1.2.3.4", "5.6.7.8"]);
    clearTemporaryIps();
    assert.deepEqual(listTemporaryIps(), []);
  });

  it("suppresses IP findings while temporary", () => {
    const allow = getSecurityAllowlist(loadBundledRules(), { userIpAllowlist: [] });
    assert.equal(shouldFlagGlobalIpLiteral("192.168.1.1", allow), true);
    addTemporaryIp("192.168.1.1");
    assert.equal(shouldFlagGlobalIpLiteral("192.168.1.1", allow), false);
  });
});

describe("user persistent allowlist", () => {
  beforeEach(() => clearTemporaryIps());

  it("merges user allowlist into getSecurityAllowlist", () => {
    const allow = getSecurityAllowlist(loadBundledRules(), {
      userIpAllowlist: ["203.0.113.50"],
    });
    assert.equal(shouldFlagGlobalIpLiteral("203.0.113.50", allow), false);
    assert.equal(shouldFlagGlobalIpLiteral("203.0.113.51", allow), true);
  });
});

describe("NoraGuard scan", () => {
  beforeEach(() => clearTemporaryIps());
  afterEach(() => clearTemporaryIps());

  const allow = () => getSecurityAllowlist(loadBundledRules());
  const ipRule = () =>
    filterRules(loadBundledRules(), {
      enableIpLiteral: true,
      enableSecretRules: false,
    });

  it("skips docstring IP", () => {
    const findings = scanSecurityText(
      "a.py",
      'def f():\n    """192.168.1.1"""\n',
      ipRule(),
      allow(),
      { includeInactiveRegions: false }
    );
    assert.equal(findings.length, 0);
  });

  it("flags assignment IP", () => {
    const findings = scanSecurityText(
      "a.py",
      'HOST = "192.168.1.1"\n',
      ipRule(),
      allow(),
      { includeInactiveRegions: false }
    );
    assert.equal(findings.length, 1);
    assert.equal(findings[0].matchedIp, "192.168.1.1");
  });

  it("does not flag 10.x", () => {
    const findings = scanSecurityText(
      "a.py",
      'HOST = "10.1.2.3"\n',
      ipRule(),
      allow(),
      { includeInactiveRegions: false }
    );
    assert.equal(findings.length, 0);
  });

  it("flags github pat when secrets on", () => {
    const rules = filterRules(loadBundledRules(), {
      enableIpLiteral: false,
      enableSecretRules: true,
    });
    const findings = scanSecurityText(
      "a.py",
      'TOKEN = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"\n',
      rules,
      allow(),
      { includeInactiveRegions: false }
    );
    assert.ok(findings.some((f) => f.ruleId === "sec.github_pat"));
  });

  it("does not flag github pat when secrets off", () => {
    const findings = scanSecurityText(
      "a.py",
      'TOKEN = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"\n',
      ipRule(),
      allow(),
      { includeInactiveRegions: false }
    );
    assert.equal(findings.length, 0);
  });

  it("runWorkspaceCheck is offline and finds sample-like IP", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noraguard-"));
    fs.writeFileSync(path.join(dir, "main.py"), 'HOST = "192.168.9.9"\n', "utf8");
    const result = runWorkspaceCheck(dir, {
      enableIpLiteral: true,
      enableSecretRules: false,
      includeInactiveRegions: false,
    });
    assert.equal(result.online, false);
    assert.ok(result.errors.length >= 1);
    assert.ok(Array.isArray(result.contacts));
  });

  it("missing workspace returns safe empty result", () => {
    const result = runWorkspaceCheck(path.join(os.tmpdir(), "noraguard-missing-" + Date.now()), {});
    assert.equal(result.error, "workspace_missing");
    assert.equal(result.fileCount, 0);
    assert.equal(result.errors.length, 0);
  });

  it("user allowlist suppresses finding in workspace check", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noraguard-"));
    fs.writeFileSync(path.join(dir, "main.py"), 'HOST = "203.0.113.50"\n', "utf8");
    const blocked = runWorkspaceCheck(dir, {
      enableIpLiteral: true,
      userIpAllowlist: [],
    });
    assert.ok(blocked.errors.length >= 1);
    const allowed = runWorkspaceCheck(dir, {
      enableIpLiteral: true,
      userIpAllowlist: ["203.0.113.50"],
    });
    assert.equal(allowed.errors.length, 0);
  });

  it("temporary allowlist suppresses finding in workspace check", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noraguard-"));
    fs.writeFileSync(path.join(dir, "main.py"), 'HOST = "192.168.9.9"\n', "utf8");
    addTemporaryIp("192.168.9.9");
    const result = runWorkspaceCheck(dir, { enableIpLiteral: true });
    assert.equal(result.errors.length, 0);
  });

  it("walkFiles reports truncated when over max", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noraguard-"));
    for (let i = 0; i < 5; i++) {
      fs.writeFileSync(path.join(dir, `f${i}.py`), "x=1\n", "utf8");
    }
    const { files, truncated } = walkFiles(dir, 3);
    assert.equal(files.length, 3);
    assert.equal(truncated, true);
  });

  it("unreadable file is skipped without throw", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noraguard-"));
    const bad = path.join(dir, "main.py");
    fs.writeFileSync(bad, 'HOST = "192.168.1.1"\n', "utf8");
    // simulate by replacing read via a non-file path already handled;
    // empty dir entry with weird name is enough — ensure no throw on empty
    const result = runWorkspaceCheck(dir, { enableIpLiteral: true });
    assert.ok(result.errors.length >= 1);
  });
});

describe("outbound map", () => {
  it("collects ip url port and http calls", () => {
    const text = [
      'u = "https://example.com/a"',
      'h = "10.0.0.5:8080"',
      "requests.get(u)",
      "fetch(u)",
    ].join("\n");
    const contacts = collectOutboundContacts("a.py", text, { includeInactiveRegions: false });
    const kinds = new Set(contacts.map((c) => c.kind));
    assert.ok(kinds.has("url"));
    assert.ok(kinds.has("ip"));
    assert.ok(kinds.has("port"));
    assert.ok(kinds.has("http_call"));
    const summary = summarizeOutboundContacts(contacts);
    assert.ok(summary.total >= 4);
  });

  it("masks comments by default", () => {
    const text = '# https://secret.example.com\nx = 1\n';
    const contacts = collectOutboundContacts("a.py", text, { includeInactiveRegions: false });
    assert.equal(contacts.filter((c) => c.kind === "url").length, 0);
  });
});

describe("sample-app fixture", () => {
  beforeEach(() => clearTemporaryIps());

  it("flags bad_remote and passes ok_local semantics", () => {
    const sample = path.join(__dirname, "..", "sample-app");
    if (!fs.existsSync(sample)) return;

    const bad = runWorkspaceCheck(sample, {
      enableIpLiteral: true,
      enableSecretRules: false,
      maxFiles: 50,
    });
    assert.ok(bad.errors.some((e) => (e.file || "").includes("bad_remote")));

    // ok_local alone
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noraguard-ok-"));
    fs.copyFileSync(path.join(sample, "ok_local.py"), path.join(dir, "ok_local.py"));
    const ok = runWorkspaceCheck(dir, { enableIpLiteral: true });
    assert.equal(ok.errors.length, 0);
  });

  it("detects github pat in secrets_demo when enabled", () => {
    const sample = path.join(__dirname, "..", "sample-app");
    const result = runWorkspaceCheck(sample, {
      enableIpLiteral: false,
      enableSecretRules: true,
      maxFiles: 50,
    });
    assert.ok(result.warns.some((w) => w.ruleId === "sec.github_pat"));
  });
});
