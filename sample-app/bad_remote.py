"""意図的に NG な IP 直書き（NoraGuard 実行ゲート確認用）。"""

# 社内セグメント誤記（検出対象）
HOST_LAN = "192.168.9.9"

# ドキュメント用の TEST-NET 公衆例（検出対象）
HOST_PUBLIC = "203.0.113.50"

PORT = 8080


def main():
    print("bad_remote demo (no real network I/O)")
    print(f"would use {HOST_LAN}:{PORT} or {HOST_PUBLIC}:{PORT}")


if __name__ == "__main__":
    main()
