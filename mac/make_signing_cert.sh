#!/bin/bash
# One time only: makes a code-signing certificate on this Mac for make_mac_app.sh to sign Flipbook with.
#
# Why: without it the app is signed "ad hoc", and macOS treats every rebuild as a brand-new app,
# so it asks again for the Downloads folder (and Desktop, Documents...) after each build.
# Signed with the same certificate every time, macOS remembers your answer.
#
# The certificate lives in your login keychain, works only on this Mac, and is only for signing
# your own builds. Remove it any time in Keychain Access (search "Flipbook Local Signing").
set -euo pipefail
NAME="${FLIPBOOK_SIGN_ID:-Flipbook Local Signing}"
KC="$HOME/Library/Keychains/login.keychain-db"
SSL=/usr/bin/openssl                        # macOS's own; its .p12 files import cleanly

if security find-certificate -c "$NAME" "$KC" >/dev/null 2>&1; then
  echo "already set up: $NAME"
  exit 0
fi

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
cat > "$T/cert.cnf" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $NAME
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
EOF
"$SSL" req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$T/cert.cnf" \
  -keyout "$T/key.pem" -out "$T/cert.pem" 2>/dev/null
PW="$("$SSL" rand -hex 16)"
"$SSL" pkcs12 -export -name "$NAME" -inkey "$T/key.pem" -in "$T/cert.pem" \
  -out "$T/id.p12" -passout "pass:$PW"
security import "$T/id.p12" -k "$KC" -P "$PW" -T /usr/bin/codesign >/dev/null
echo "made: $NAME (now run ./make_mac_app.sh)"
