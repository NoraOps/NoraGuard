"""ローカル向け — NoraGuard は通す想定（10.* / 127.*）。"""

HOST_LOOP = "127.0.0.1"
HOST_PRIV = "10.0.0.5"


def main():
    print("ok_local demo")
    print(f"loop={HOST_LOOP} priv={HOST_PRIV}")


if __name__ == "__main__":
    main()
