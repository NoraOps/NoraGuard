const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { scanSecurityText, filterRules, loadBundledRules, runWorkspaceCheck } = require("../src/checkEngine");
const { getSecurityAllowlist } = require("../src/securityAllowlist");

describe("NoraGuard rules filter", () => {
  it("enables only IP by default", () => {
    const bundle = loadBundledRules();
    const rules = filterRules(bundle, { enableIpLiteral: true, enableSecretRules: false });
    assert.equal(rules.length, 1);
    assert.equal(rules[0].id, "sec.ip_literal");
  });

  it("includes secrets when enabled", () => {
    const bundle = loadBundledRules();
    const rules = filterRules(bundle, { enableIpLiteral: true, enableSecretRules: true });
    assert.ok(rules.length > 1);
    assert.ok(rules.some((r) => r.group === "secret"));
  });
});

describe("NoraGuard scan", () => {
  const allow = getSecurityAllowlist(loadBundledRules());
  const ipRule = filterRules(loadBundledRules(), {
    enableIpLiteral: true,
    enableSecretRules: false,
  });

  it("skips docstring IP", () => {
    const findings = scanSecurityText(
      "a.py",
      'def f():\n    """192.168.1.1"""\n',
      ipRule,
      allow,
      { includeInactiveRegions: false }
    );
    assert.equal(findings.length, 0);
  });

  it("flags assignment IP", () => {
    const findings = scanSecurityText(
      "a.py",
      'HOST = "192.168.1.1"\n',
      ipRule,
      allow,
      { includeInactiveRegions: false }
    );
    assert.equal(findings.length, 1);
  });

  it("runWorkspaceCheck is offline", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noraguard-"));
    fs.writeFileSync(path.join(dir, "main.py"), 'HOST = "192.168.9.9"\n', "utf8");
    const result = runWorkspaceCheck(dir, {
      enableIpLiteral: true,
      enableSecretRules: false,
      includeInactiveRegions: false,
    });
    assert.equal(result.online, false);
    assert.ok(result.errors.length >= 1);
  });
});
