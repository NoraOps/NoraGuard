"""外向き接点マップ用（実通信しない・IP エラーは出さない想定）。"""

API = "https://example.com/api/v1/health"
BACKUP = "http://example.org:8443/status"
LAN_PROBE = "10.0.0.5:9000"


def pretend_clients():
    # マップ検出用（実行されない）
    if False:
        import requests

        requests.get(API)
        fetch = None  # type: ignore
        fetch(API)  # noqa: F821 — パターン検出用
    print("outbound_demo contacts only")
    print(API, BACKUP, LAN_PROBE)


if __name__ == "__main__":
    pretend_clients()
