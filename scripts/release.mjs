#!/usr/bin/env node
// Usage: npm run release -- 0.2.0
// Sets the version in package.json, src-tauri/tauri.conf.json and Cargo.toml,
// commits, and creates tag v0.2.0. Push with: git push && git push --tags
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v ?? "")) {
  console.error("Usage: npm run release -- <major.minor.patch>");
  process.exit(1);
}
const json = (p, f) => {
  const o = JSON.parse(readFileSync(p, "utf8"));
  f(o);
  writeFileSync(p, JSON.stringify(o, null, 2) + "\n");
};
json("package.json", (o) => (o.version = v));
json("src-tauri/tauri.conf.json", (o) => (o.version = v));
const cargo = readFileSync("Cargo.toml", "utf8").replace(/(\[workspace\.package\][^[]*?version = ")[^"]+(")/, `$1${v}$2`);
writeFileSync("Cargo.toml", cargo);
const git = (...a) => execFileSync("git", a, { stdio: "inherit" });
execFileSync("cargo", ["update", "--workspace", "--offline"], { stdio: "inherit" });
git("add", "package.json", "src-tauri/tauri.conf.json", "Cargo.toml", "Cargo.lock");
git("commit", "-m", `chore: release v${v}`);
git("tag", `v${v}`);
console.log(`\nTagged v${v}. Push with: git push && git push --tags`);
