# NoraGuard

完全オフラインの「お守り」拡張です。サーバー不要で、**F5 / デバッグ / Run 実行の直前に割り込み**、ワークスペース内の IP 直書き（と任意で秘密情報）をルールベースで止めます。外向き接点マップで「どこに触れうるか」も可視化します。

NoraOps4code とは別配布です。将来の統合を見据えた子供リポジトリとして置いています。

## インストール（ビルド済み）

`dist/noraguard-0.2.0.vsix` を Cursor / VS Code で「拡張機能: VSIX からのインストール」してください。

再パッケージ:

```bash
python scripts/build_vsix.py
```

## 使い方（最短）

1. 拡張を有効にしたワークスペースで **F5** または Run and Debug の ▶
2. 危険な IP 直書きがあると **モーダルで実行ブロック**
3. 必要なら「一時許可して実行」（**再起動で消える**）または設定の永続ホワイトリスト
4. コマンドパレット:
   - `NoraGuard: ワークスペースをチェック`
   - `NoraGuard: 外向き接点マップを開く`
   - `NoraGuard: ドキュメントを開く`
   - `NoraGuard: IP を一時許可（今回の起動のみ）`
   - `NoraGuard: 一時許可リストを表示` / `クリア`

手動確認用サンプルは [`sample-app/`](./sample-app/) を参照。  
機能の説明はコマンド **NoraGuard: ドキュメントを開く**（同梱 HTML）にもあります。

## 何を守るか

| 対象 | 既定 | 内容 |
|------|------|------|
| IP 直書き | ON / error | 公衆 IP・172.*・192.168 / 168 系。誤接続防止 |
| 秘密情報 | OFF | パスワード、GitHub PAT、Gitea PAT、トークン等 |
| 外向き接点マップ | 可視化 | IP / URL / ポート / `fetch`・`requests` 等 |

**ゲート対象:** F5・デバッグ開始・Run and Debug の実行ボタン（`launch.json` 経由）。  
**対象外の例:** 言語拡張の「ターミナルで実行」などデバッグ構成を使わない起動。本リポジトリ開発時の Extension Host 起動。

## ホワイトリスト

- **永続:** 設定 `noraguard.ipAllowlist`（配列）
- **一時:** ブロック時の「一時許可して実行」、または一時許可コマンド。**VS Code / Cursor 再起動で消える**

## デフォルト設定

| 設定 | デフォルト | 意味 |
|------|------------|------|
| `noraguard.enableIpLiteral` | `true` | IP 直書きチェック |
| `noraguard.enableSecretRules` | `false` | パスワード / GitHub PAT 等 |
| `noraguard.ipAllowlist` | `[]` | 永続ホワイトリスト |
| `noraguard.gateDebugStart` | `true` | F5/デバッグ/▼ に割り込み |
| `noraguard.blockOnError` | `true` | error で実行ブロック |
| `noraguard.includeInactiveRegions` | `false` | コメント・docstring も見る |
| `noraguard.maxFiles` | `500` | 1 回の最大ファイル数 |
| `noraguard.scanOutboundMap` | `true` | 外向き接点の収集 |

コメントや Python の文レベル docstring はデフォルトで判定外です。`HOST = """192.168.1.1"""` のような代入リテラルは検出します。  
`10.*` やループバックはノイズ低減のため IP ルールでは検出しません（allowlist 不要）。

## 開発

1. このフォルダを開き F5（`Run NoraGuard Extension`）→ Extension Development Host
2. Host 側で `sample-app` フォルダを開いてデバッグ構成を試す
3. テスト:

```bash
node --test test/*.test.js
```

## ライセンス

MIT
