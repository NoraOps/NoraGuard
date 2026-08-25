const vscode = require("vscode");
const path = require("path");
const fs = require("fs");
const { runWorkspaceCheck } = require("./checkEngine");
const {
  addTemporaryIps,
  clearTemporaryIps,
  listTemporaryIps,
} = require("./sessionAllowlist");

/** @type {vscode.DiagnosticCollection} */
let diagnostics;

/** @type {vscode.StatusBarItem} */
let statusBar;

/** 再入防止（ゲート内から debug を再開しない） */
let gateDepth = 0;

function getSettings() {
  const cfg = vscode.workspace.getConfiguration("noraguard");
  return {
    enableIpLiteral: cfg.get("enableIpLiteral", true),
    enableSecretRules: cfg.get("enableSecretRules", false),
    includeInactiveRegions: cfg.get("includeInactiveRegions", false),
    maxFiles: cfg.get("maxFiles", 500),
    userIpAllowlist: cfg.get("ipAllowlist", []) || [],
    gateDebugStart: cfg.get("gateDebugStart", true),
    blockOnError: cfg.get("blockOnError", true),
    collectOutbound: cfg.get("scanOutboundMap", true),
  };
}

function severityOf(finding) {
  return finding.severity === "error"
    ? vscode.DiagnosticSeverity.Error
    : vscode.DiagnosticSeverity.Warning;
}

function publishDiagnostics(workspaceRoot, findings) {
  diagnostics.clear();
  /** @type {Map<string, vscode.Diagnostic[]>} */
  const byFile = new Map();
  for (const f of findings) {
    const full = path.join(workspaceRoot, f.file);
    const uri = vscode.Uri.file(full);
    const line = Math.max(0, (f.line || 1) - 1);
    const colHint = Math.min(200, (f.snippet || "").length || 80);
    const range = new vscode.Range(line, 0, line, Math.max(1, colHint));
    const diag = new vscode.Diagnostic(
      range,
      `[${f.ruleId}] ${f.message}`,
      severityOf(f)
    );
    diag.source = "NoraGuard";
    const list = byFile.get(uri.toString()) || [];
    list.push(diag);
    byFile.set(uri.toString(), list);
  }
  for (const [uriStr, list] of byFile) {
    diagnostics.set(vscode.Uri.parse(uriStr), list);
  }
}

function updateStatusBar(result) {
  if (!statusBar) return;
  if (!result) {
    statusBar.text = "$(shield) NoraGuard";
    statusBar.tooltip = "NoraGuard: ワークスペースをチェック";
    return;
  }
  const err = result.errors?.length || 0;
  const warn = result.warns?.length || 0;
  if (err) {
    statusBar.text = `$(shield) NoraGuard: ${err} err`;
    statusBar.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
  } else if (warn) {
    statusBar.text = `$(shield) NoraGuard: ${warn} warn`;
    statusBar.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
  } else {
    statusBar.text = "$(shield) NoraGuard: OK";
    statusBar.backgroundColor = undefined;
  }
  const trunc = result.truncated ? " · ファイル上限で打ち切り" : "";
  statusBar.tooltip = `${result.fileCount} files · err ${err} · warn ${warn}${trunc}`;
}

function workspaceRoot() {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || null;
}

async function runCheck(options = {}) {
  const root = workspaceRoot();
  if (!root) {
    return { ok: false, reason: "no_workspace", result: null };
  }
  const settings = { ...getSettings(), ...options.settingsOverride };
  const result = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "NoraGuard: チェック中…",
      cancellable: false,
    },
    async () => runWorkspaceCheck(root, settings)
  );
  publishDiagnostics(root, result.findings || []);
  updateStatusBar(result);
  return { ok: true, reason: null, result, root };
}

function formatSummary(result) {
  const trunc = result.truncated ? " · ⚠ファイル上限打ち切り" : "";
  return `NoraGuard: ${result.fileCount} ファイル · ルール ${result.ruleCount} · エラー ${result.errors.length} · 警告 ${result.warns.length}${trunc}（完全オフライン）`;
}

async function checkWorkspace() {
  const { ok, result } = await runCheck();
  if (!ok || !result) {
    vscode.window.showWarningMessage("NoraGuard: ワークスペースフォルダを開いてください。");
    return;
  }
  const msg = formatSummary(result);
  if (result.errors.length) {
    vscode.window.showErrorMessage(msg, "外向きマップ", "ドキュメント").then((pick) => {
      if (pick === "外向きマップ") vscode.commands.executeCommand("noraguard.showOutboundMap");
      if (pick === "ドキュメント") vscode.commands.executeCommand("noraguard.openDocs");
    });
  } else if (result.warns.length) {
    vscode.window.showWarningMessage(msg);
  } else {
    vscode.window.showInformationMessage(msg);
  }
}

/**
 * 実行ゲート。true = 続行可。
 * @param {{ silent?: boolean }} [opts]
 */
async function evaluateGate(opts = {}) {
  const settings = getSettings();
  if (!settings.gateDebugStart) return { allow: true, result: null };

  const { ok, result } = await runCheck({
    settingsOverride: { collectOutbound: settings.collectOutbound },
  });
  if (!ok || !result) {
    // ワークスペース無しでもデバッグは許可（拡張開発など）
    return { allow: true, result: null };
  }

  if (!settings.blockOnError) {
    return { allow: true, result };
  }

  if (!result.errors.length) {
    return { allow: true, result };
  }

  if (opts.silent) {
    return { allow: false, result };
  }

  const ips = [
    ...new Set(
      result.errors.filter((e) => e.matchedIp).map((e) => e.matchedIp)
    ),
  ];
  const detail = ips.length
    ? `検出 IP: ${ips.slice(0, 5).join(", ")}${ips.length > 5 ? "…" : ""}`
    : `${result.errors.length} 件のエラー`;

  const pick = await vscode.window.showErrorMessage(
    `NoraGuard が実行をブロックしました。${detail}`,
    { modal: true },
    "一時許可して実行",
    "外向きマップ",
    "Problems を開く",
    "キャンセル"
  );

  if (pick === "外向きマップ") {
    await vscode.commands.executeCommand("noraguard.showOutboundMap");
    return { allow: false, result };
  }
  if (pick === "Problems を開く") {
    await vscode.commands.executeCommand("workbench.actions.view.problems");
    return { allow: false, result };
  }
  if (pick === "一時許可して実行") {
    if (ips.length) {
      addTemporaryIps(ips);
    } else {
      const typed = await vscode.window.showInputBox({
        prompt: "一時許可する IP を入力（カンマ区切り可）",
        placeHolder: "192.168.1.1",
      });
      if (!typed) return { allow: false, result };
      addTemporaryIps(typed.split(/[\s,;]+/).filter(Boolean));
    }
    const again = await runCheck();
    if (again.result?.errors?.length) {
      vscode.window.showErrorMessage(
        `NoraGuard: まだエラーが ${again.result.errors.length} 件あります。永続ホワイトリストやコード修正を確認してください。`
      );
      return { allow: false, result: again.result };
    }
    vscode.window.showInformationMessage(
      "NoraGuard: 一時許可しました（VS Code / Cursor 再起動まで有効）。"
    );
    return { allow: true, result: again.result };
  }

  return { allow: false, result };
}

function openSettings() {
  return vscode.commands.executeCommand("workbench.action.openSettings", "noraguard");
}

async function allowIpTemporarily() {
  const typed = await vscode.window.showInputBox({
    prompt: "一時許可する IP（今回の VS Code / Cursor 起動のみ。カンマ区切り可）",
    placeHolder: "192.168.1.10, 203.0.113.5",
  });
  if (!typed) return;
  const n = addTemporaryIps(typed.split(/[\s,;]+/).filter(Boolean));
  vscode.window.showInformationMessage(
    `NoraGuard: ${n} 件を一時許可しました（再起動で消えます）。現在: ${listTemporaryIps().join(", ") || "(なし)"}`
  );
}

function clearTemporaryAllowlistCmd() {
  clearTemporaryIps();
  vscode.window.showInformationMessage("NoraGuard: 一時許可リストをクリアしました。");
}

function showTemporaryAllowlistCmd() {
  const list = listTemporaryIps();
  vscode.window.showInformationMessage(
    list.length
      ? `NoraGuard 一時許可: ${list.join(", ")}`
      : "NoraGuard: 一時許可は空です（再起動後も空）。"
  );
}

function getExtensionRoot(context) {
  return context.extensionPath;
}

async function openDocs(context) {
  const docsPath = path.join(getExtensionRoot(context), "resources", "docs", "index.html");
  if (!fs.existsSync(docsPath)) {
    vscode.window.showErrorMessage("NoraGuard: ドキュメントが見つかりません。");
    return;
  }
  const panel = vscode.window.createWebviewPanel(
    "noraguardDocs",
    "NoraGuard ドキュメント",
    vscode.ViewColumn.Beside,
    {
      enableScripts: false,
      localResourceRoots: [vscode.Uri.file(path.join(getExtensionRoot(context), "resources", "docs"))],
    }
  );
  let html = fs.readFileSync(docsPath, "utf8");
  const baseUri = panel.webview.asWebviewUri(
    vscode.Uri.file(path.join(getExtensionRoot(context), "resources", "docs"))
  );
  html = html.replace(/<base href="[^"]*">/, "").replace(
    "<head>",
    `<head>\n  <base href="${baseUri.toString()}/">`
  );
  panel.webview.html = html;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function showOutboundMap() {
  const { ok, result } = await runCheck();
  if (!ok || !result) {
    vscode.window.showWarningMessage("NoraGuard: ワークスペースフォルダを開いてください。");
    return;
  }
  const contacts = result.contacts || [];
  const summary = result.outboundSummary || { total: 0, byKind: {} };
  const panel = vscode.window.createWebviewPanel(
    "noraguardOutbound",
    "NoraGuard 外向き接点マップ",
    vscode.ViewColumn.Beside,
    { enableScripts: false }
  );

  const rows = contacts
    .map(
      (c) => `<tr>
      <td>${escapeHtml(c.kind)}</td>
      <td><code>${escapeHtml(c.value)}</code></td>
      <td>${escapeHtml(c.file)}:${c.line}</td>
      <td><code>${escapeHtml(c.snippet)}</code></td>
    </tr>`
    )
    .join("\n");

  panel.webview.html = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <style>
    :root { color-scheme: light dark; }
    body { font-family: system-ui, sans-serif; padding: 1.25rem; line-height: 1.45; }
    h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
    .meta { opacity: 0.85; margin-bottom: 1rem; }
    table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
    th, td { border-bottom: 1px solid color-mix(in srgb, canvastext 18%, transparent); padding: 0.4rem 0.5rem; text-align: left; vertical-align: top; }
    th { opacity: 0.7; font-weight: 600; }
    code { font-size: 0.85em; word-break: break-all; }
    .pill { display: inline-block; margin-right: 0.5rem; padding: 0.15rem 0.5rem; border: 1px solid color-mix(in srgb, canvastext 25%, transparent); border-radius: 4px; }
  </style>
</head>
<body>
  <h1>外向き接点マップ</h1>
  <p class="meta">完全オフラインでソースから抽出した「外に触れうる接点」です。実行ブロック判定とは別に可視化します。</p>
  <p>
    <span class="pill">合計 ${summary.total}</span>
    <span class="pill">IP ${summary.byKind.ip || 0}</span>
    <span class="pill">URL ${summary.byKind.url || 0}</span>
    <span class="pill">port ${summary.byKind.port || 0}</span>
    <span class="pill">HTTP呼出 ${summary.byKind.http_call || 0}</span>
  </p>
  <table>
    <thead><tr><th>種別</th><th>値</th><th>場所</th><th>行</th></tr></thead>
    <tbody>
      ${rows || '<tr><td colspan="4">接点は見つかりませんでした。</td></tr>'}
    </tbody>
  </table>
</body>
</html>`;
}

/**
 * F5 / ▼ / Run and Debug の直前フック。
 */
function registerDebugGate(context) {
  const provider = {
    async resolveDebugConfiguration(_folder, config) {
      if (gateDepth > 0) return config;
      const settings = getSettings();
      if (!settings.gateDebugStart) return config;

      // 拡張ホスト自身の起動はゲート対象外（本リポジトリ開発用）
      if (config && config.type === "extensionHost") {
        return config;
      }

      gateDepth += 1;
      try {
        const { allow } = await evaluateGate();
        if (!allow) {
          return undefined; // 実行キャンセル
        }
        return config;
      } finally {
        gateDepth -= 1;
      }
    },
  };

  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider("*", provider)
  );
}

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  diagnostics = vscode.languages.createDiagnosticCollection("noraguard");
  context.subscriptions.push(diagnostics);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusBar.command = "noraguard.checkWorkspace";
  statusBar.text = "$(shield) NoraGuard";
  statusBar.tooltip = "NoraGuard: ワークスペースをチェック";
  statusBar.show();
  context.subscriptions.push(statusBar);

  context.subscriptions.push(
    vscode.commands.registerCommand("noraguard.checkWorkspace", checkWorkspace),
    vscode.commands.registerCommand("noraguard.openSettings", openSettings),
    vscode.commands.registerCommand("noraguard.openDocs", () => openDocs(context)),
    vscode.commands.registerCommand("noraguard.showOutboundMap", showOutboundMap),
    vscode.commands.registerCommand("noraguard.allowIpTemporarily", allowIpTemporarily),
    vscode.commands.registerCommand("noraguard.clearTemporaryAllowlist", clearTemporaryAllowlistCmd),
    vscode.commands.registerCommand("noraguard.showTemporaryAllowlist", showTemporaryAllowlistCmd)
  );

  registerDebugGate(context);

  // 起動時に軽くステータス更新（非ブロッキング）
  setTimeout(() => {
    runCheck().catch(() => {});
  }, 800);
}

function deactivate() {
  clearTemporaryIps();
  diagnostics?.dispose();
  statusBar?.dispose();
}

module.exports = {
  activate,
  deactivate,
  // tests / advanced
  evaluateGate,
  getSettings,
};
