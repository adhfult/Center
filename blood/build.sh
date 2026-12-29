#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
mkdir -p ../target/release
timeout 180 blood build --release --offline -o ../target/release/center-blood
