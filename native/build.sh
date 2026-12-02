#!/bin/sh
# Builds tkb-helper as one universal binary (Intel + Apple Silicon) into build/native/.
set -e
cd "$(dirname "$0")/.."
mkdir -p build/native
for arch in x86_64 arm64; do
  swiftc -O -target "$arch-apple-macos13.0" -o "build/native/tkb-helper-$arch" native/helper.swift
done
lipo -create -output build/native/tkb-helper build/native/tkb-helper-x86_64 build/native/tkb-helper-arm64
rm build/native/tkb-helper-x86_64 build/native/tkb-helper-arm64
codesign --force --sign - build/native/tkb-helper
lipo -archs build/native/tkb-helper
