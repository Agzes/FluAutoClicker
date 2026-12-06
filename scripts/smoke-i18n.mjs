import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cwd } from "node:process";

const langDir = resolve(cwd(), "src/lang");

const files = [
  "en.json", "ru.json", "de.json", "fr.json",
  "es.json", "zh.json", "pt.json", "ja.json", "ko.json",
];

const dicts = {};
for (const file of files) {
  const path = resolve(langDir, file);
  const raw = readFileSync(path, "utf8");
  try {
    dicts[file] = JSON.parse(raw);
  } catch (e) {
    console.error(`FAIL: ${file} is not valid JSON — ${e.message}`);
    process.exit(1);
  }
}

const ref = dicts["en.json"];
const refKeys = Object.keys(ref).sort();

let failed = false;

const emptyRefKeys = refKeys.filter((k) => ref[k] === "");
if (emptyRefKeys.length) {
  console.error(`FAIL: en.json has empty values for: ${emptyRefKeys.join(", ")}`);
  failed = true;
}

function extractPlaceholders(value) {
  if (typeof value !== "string") return [];
  const matches = value.match(/\{[a-zA-Z0-9_]+\}/g);
  return matches ? [...new Set(matches)].sort() : [];
}

for (const file of files) {
  const dict = dicts[file];
  const keys = Object.keys(dict).sort();

  if (keys.length !== refKeys.length) {
    console.error(`FAIL: ${file} has ${keys.length} keys, expected ${refKeys.length}`);
    failed = true;
  }

  const missing = refKeys.filter((k) => !(k in dict));
  if (missing.length) {
    console.error(`FAIL: ${file} is missing keys: ${missing.join(", ")}`);
    failed = true;
  }

  const extra = keys.filter((k) => !(k in ref));
  if (extra.length) {
    console.error(`FAIL: ${file} has extra keys not in en.json: ${extra.join(", ")}`);
    failed = true;
  }

  for (const key of refKeys) {
    if (!(key in dict)) continue;
    const expected = extractPlaceholders(ref[key]);
    const actual = extractPlaceholders(dict[key]);
    if (expected.join(",") !== actual.join(",")) {
      console.error(
        `FAIL: ${file} key "${key}" placeholder mismatch: expected [${expected.join(", ")}], got [${actual.join(", ")}]`,
      );
      failed = true;
    }
  }
}

function collectUsedKeys(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectUsedKeys(full, out);
      continue;
    }
    if (!/\.(ts|html)$/.test(entry.name)) continue;
    const text = readFileSync(full, "utf8");
    for (const match of text.matchAll(/\bt\(\s*"([a-zA-Z0-9_.-]+)"/g)) {
      out.add(match[1]);
    }
    for (const match of text.matchAll(/data-i18n(?:-[a-z]+)?="([a-zA-Z0-9_.-]+)"/g)) {
      out.add(match[1]);
    }
  }
}

const usedKeys = new Set();
collectUsedKeys(resolve(cwd(), "src"), usedKeys);
const missingFromRef = [...usedKeys].filter((k) => !(k in ref)).sort();
if (missingFromRef.length) {
  console.error(`FAIL: keys used in src/ missing from en.json: ${missingFromRef.join(", ")}`);
  failed = true;
}

if (failed) {
  console.error("\ni18n smoke check failed.");
  process.exit(1);
}

console.log(`i18n smoke check passed. ${files.length} languages, ${refKeys.length} keys each.`);
