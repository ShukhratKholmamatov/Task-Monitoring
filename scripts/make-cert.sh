#!/bin/sh
# Self-signed TLS certificate for a private network. Replace with a certificate from your
# organization's CA when available (same file names).
set -eu
cd "$(dirname "$0")/.."
host=${1:-tracking.local}
mkdir -p infrastructure/certs
openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
  -keyout infrastructure/certs/tls.key -out infrastructure/certs/tls.crt \
  -subj "/CN=$host" -addext "subjectAltName=DNS:$host,DNS:localhost,IP:127.0.0.1"
chmod 600 infrastructure/certs/tls.key
echo "certificate written to infrastructure/certs/ for $host"
