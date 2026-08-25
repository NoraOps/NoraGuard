# NoraGuard 試用サンプル

意図的に「危ない直書き」と「安全な書き方」を混ぜた小さなアプリです。
NoraGuard の実行ゲート・外向きマップ・一時許可を手で確認できます。

## 前提

1. NoraGuard 拡張を読み込む（リポジトリで F5 → Extension Development Host）
2. **Development Host 側**でこの `sample-app` フォルダを開く  
   （親の NoraGuard リポジトリ全体ではなく、このフォルダをワークスペースにするのが確実です）

## ファイル

| ファイル | 内容 |
|---------|------|
| `bad_remote.py` | 192.168 / 公衆 IP 直書き → **実行ブロックされる想定** |
| `ok_local.py` | 127.0.0.1 / 10.* のみ → **通過する想定** |
| `secrets_demo.py` | GitHub PAT 風文字列（秘密ルール ON 時に警告） |
| `outbound_demo.py` | URL / requests / fetch 相当の接点（マップ用） |

## 手動確認手順（最短）

### A. デバッグゲート（主機能）

1. Development Host で `sample-app` を開く
2. Run and Debug → **Bad: remote IP（ブロック想定）** を選び ▶ / F5
3. NoraGuard のモーダルでブロックされること
4. 「外向きマップ」や Problems に `192.168.9.9` / `203.0.113.50` が出ること
5. 「一時許可して実行」→ そのセッションでは通ること
6. コマンド「一時許可リストを表示」で IP が見えること
7. Cursor / VS Code を再起動すると一時許可が消え、再びブロックされること

### B. 安全側

1. **Ok: local only（通過想定）** を F5
2. ブロックされず `ok_local.py` が動くこと

### C. 永続ホワイトリスト

1. 設定 `noraguard.ipAllowlist` に `["192.168.9.9"]` を追加
2. Bad 構成を F5 → `192.168.9.9` は無視され、残りの NG IP だけでブロック or 通過を確認
3. 試し終わったら設定を空に戻す

### D. 外向き接点マップ

1. コマンドパレット → `NoraGuard: 外向き接点マップを開く`
2. IP / URL / HTTP 呼び出しが表形式で出ること

### E. ドキュメント

1. `NoraGuard: ドキュメントを開く`
2. HTML が Webview で表示されること

### F. 秘密系（任意）

1. 設定で `noraguard.enableSecretRules` を true
2. `NoraGuard: ワークスペースをチェック`
3. `secrets_demo.py` の GitHub PAT 風が警告になること
4. 終わったら false に戻す

## 注意

- サンプル内の IP / トークンは **架空** です。実サービスには繋がりません。
- `bad_remote.py` はデモ用に `print` するだけで、実際の通信はしません。
