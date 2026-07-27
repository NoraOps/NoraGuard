const vscode = require("vscode");
const path = require("path");
const { runWorkspaceCheck } = require("./checkEngine");

/** @type {vscode.DiagnosticCollection} */
let diagnostics;

function getSettings() {
  const cfg = vscode.workspace.getConfiguration("noraguard");
  return {
    enableIpLiteral: cfg.get("enableIpLiteral", true),
    enableSecretRules: cfg.get("enableSecretRules", false),
    includeInactiveRegions: cfg.get("includeInactiveRegions", false),
    maxFiles: cfg.get("maxFiles", 500),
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
    const range = new vscode.Range(line, 0, line, 200);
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

async function checkWorkspace() {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    vscode.window.showWarningMessage("NoraGuard: ワークスペースフォルダを開いてください。");
    return;
  }
  const root = folder.uri.fsPath;
  const settings = getSettings();
  const result = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "NoraGuard: チェック中…",
      cancellable: false,
    },
    async () => runWorkspaceCheck(root, settings)
  );

  publishDiagnostics(root, result.findings);

  const msg = `NoraGuard: ${result.fileCount} ファイル · ルール ${result.ruleCount} · エラー ${result.errors.length} · 警告 ${result.warns.length}（完全オフライン）`;
  if (result.errors.length) {
    vscode.window.showErrorMessage(msg);
  } else if (result.warns.length) {
    vscode.window.showWarningMessage(msg);
  } else {
    vscode.window.showInformationMessage(msg);
  }
}

function openSettings() {
  return vscode.commands.executeCommand("workbench.action.openSettings", "noraguard");
}

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  diagnostics = vscode.languages.createDiagnosticCollection("noraguard");
  context.subscriptions.push(diagnostics);
  context.subscriptions.push(
    vscode.commands.registerCommand("noraguard.checkWorkspace", checkWorkspace),
    vscode.commands.registerCommand("noraguard.openSettings", openSettings)
  );
}

function deactivate() {
  diagnostics?.dispose();
}

module.exports = { activate, deactivate };
