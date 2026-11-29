#!/usr/bin/env bash
# Pack @loomboard/chat and @loomboard/workflow from this tree, install the
# tarballs into a minimal Next.js app and run `next build`.
#
# Both are built and tested by Vite, which accepts what other bundlers refuse.
# Chat 0.11.0 shipped a Vite-only `?url` import of the pdf.js worker, and the
# def-fields stylesheet it imports a comment closed early by a "*/": a Next.js
# host's build (Turbopack) failed on both and nothing here noticed.
#
# Run from the repo root after `npm ci`.
# Usage: scripts/ci/nextjs-host/run.sh [workdir]   (default: a temp dir)
set -euo pipefail

root=$(git rev-parse --show-toplevel)
work=${1:-$(mktemp -d)}
cd "$root"

mkdir -p "$work/tgz"
npm run build:lib
npm pack --ignore-scripts --pack-destination "$work/tgz"
npm -w @loomboard/workflow run build:lib
npm -w @loomboard/workflow pack --ignore-scripts --pack-destination "$work/tgz"

rm -rf "$work/app"
cp -R scripts/ci/nextjs-host/fixture "$work/app"
# Their @loomcycle dependencies come from npm at the versions they pin, as a
# host gets them. @loomcycle/client and react are host-provided peers.
WORK="$work" node -e '
  const fs = require("fs");
  const { WORK } = process.env;
  const tgz = (prefix) => "file:" + WORK + "/tgz/" + fs.readdirSync(WORK + "/tgz").find((f) => f.startsWith(prefix));
  const root = require("./package.json");
  const pkg = {
    name: "nextjs-host-fixture", private: true,
    dependencies: {
      next: "16.2.11", react: "19.2.4", "react-dom": "19.2.4",
      "@loomcycle/client": root.devDependencies["@loomcycle/client"] ?? root.dependencies["@loomcycle/client"],
      "@loomboard/chat": tgz("loomboard-chat-"),
      "@loomboard/workflow": tgz("loomboard-workflow-"),
    },
  };
  fs.writeFileSync(WORK + "/app/package.json", JSON.stringify(pkg, null, 2));
'

cd "$work/app"
npm install --no-audit --no-fund
NEXT_TELEMETRY_DISABLED=1 npx next build
