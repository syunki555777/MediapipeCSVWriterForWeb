#!/usr/bin/env bash
set -euo pipefail

# 使い方:
#   ./https-serve.sh            # 8443番でカレント配信
#   ./https-serve.sh 9443       # 9443番でカレント配信
#   ./https-serve.sh 8443 ./public  # 8443番で ./public を配信
#
# 環境変数で上書き可: CERT, KEY

PORT="${1:-8443}"
SERVE_DIR="${2:-$(pwd)}"
CERT="${CERT:-cert.pem}"
KEY="${KEY:-key.pem}"

echo "📂 公開ディレクトリ: $SERVE_DIR"
echo "🔐 証明書: ${CERT} / 鍵: ${KEY}"

# mkcert があれば高品質なローカル証明書を使用、無ければ OpenSSL で簡易自己署名
if command -v mkcert >/dev/null 2>&1; then
  if [ ! -f "$CERT" ] || [ ! -f "$KEY" ]; then
    echo "🔧 mkcert で証明書を作成します（localhost 用）"
    mkcert -install >/dev/null 2>&1 || true
    mkcert -key-file "$KEY" -cert-file "$CERT" localhost
  fi
else
  if [ ! -f "$CERT" ] || [ ! -f "$KEY" ]; then
    echo "🔧 OpenSSL で簡易自己署名証明書を作成します（1日有効・CN=localhost）"
    openssl req -x509 -newkey rsa:2048 -nodes \
      -keyout "$KEY" -out "$CERT" -days 1 \
      -subj "/CN=localhost"
  fi
fi

echo "🚀 HTTPS サーバー起動: https://localhost:${PORT}"
echo "⏹ 停止: Ctrl+C"

# ===== ここから埋め込み Python でTLSサーバー起動 =====
PORT="$PORT" SERVE_DIR="$SERVE_DIR" CERT="$CERT" KEY="$KEY" \
python3 - <<'PY'
import os, ssl, sys, http.server

PORT = int(os.environ.get("PORT", "8443"))
SERVE_DIR = os.environ.get("SERVE_DIR", ".")
CERT = os.environ["CERT"]
KEY = os.environ["KEY"]

os.chdir(SERVE_DIR)

class Handler(http.server.SimpleHTTPRequestHandler):
    # ログを少し見やすく
    def log_message(self, fmt, *args):
        sys.stderr.write("%s - - [%s] %s\n" %
                         (self.client_address[0], self.log_date_time_string(), fmt % args))

httpd = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), Handler)

ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(certfile=CERT, keyfile=KEY)
httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)

print(f"Serving HTTPS on https://localhost:{PORT} (dir: {os.getcwd()}) ...")
try:
    httpd.serve_forever()
except KeyboardInterrupt:
    pass
PY
