#!/usr/bin/env bash
# Run inside the public site checkout. A destination argument is optional.
set -euo pipefail
cd "$(dirname "$0")"
out=${1:-../../EasyQECC/pkg/boris}
bindgen=${WASM_BINDGEN:-wasm-bindgen}
version=$(awk '/^name = "wasm-bindgen"$/{getline; gsub(/"/,"",$3);print $3;exit}' Cargo.lock)
if [[ $("$bindgen" --version) != "wasm-bindgen $version" ]]; then
  echo "Install wasm-bindgen-cli $version or set WASM_BINDGEN to its path." >&2
  exit 1
fi
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$HOME/.cargo=/cargo --remap-path-prefix=$PWD=/boris"
cargo build --release --locked --target wasm32-unknown-unknown --lib
"$bindgen" --out-dir "$out" --out-name boris --target web --no-typescript \
  "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/easyqecc_boris.wasm"
