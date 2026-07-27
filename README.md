# NoraGuard

完全オフラインの「お守り」拡張です。サーバー不要で、ワークスペース内の **IP 直書き** と（任意で）**秘密情報らしき直書き** をルールベースでチェックします。

NoraOps4code とは別配布です。将来の統合を見据えた子供リポジトリとして置いています。

## インストール（ビルド済み）

`dist/noraguard-0.1.0.vsix` を Cursor / VS Code で「拡張機能: VSIX からのインストール」してください。

再パッケージ:

```bash
python scripts/build_vsix.py
```

## 使い方

1. コマンドパレット（`Ctrl+Shift+P`）→ **NoraGuard: ワークスペースをチェック**
2. 結果は Problems パネルに出ます
3. 設定は **NoraGuard: 設定を開く**

## デフォルト

| 設定 | デフォルト | 意味 |
|------|------------|------|
| `noraguard.enableIpLiteral` | `true` | IP 直書きチェック |
| `noraguard.enableSecretRules` | `false` | パスワード / API キー等 |
| `noraguard.includeInactiveRegions` | `false` | コメント・docstring も見る（通常は除外） |

コメントや Python の文レベル docstring はデフォルトで判定外です。`HOST = """192.168.1.1"""` のような代入リテラルは検出します。

## 開発

VS Code / Cursor でこのフォルダを開き、「拡張機能: 拡張機能ホストのデバッグ」相当で読み込むか、`F5` 用 launch を追加してください。
