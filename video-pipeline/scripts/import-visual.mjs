import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readVisualAsset } from "../src/visual-assets.mjs";

// Import a reviewed local file. URLs from the editorial plan are attribution only.
const [file] = process.argv.slice(2);
if (!file || process.argv.length !== 3) throw new Error("Usage: bun run import-visual <local-image>");
const { body, digest } = await readVisualAsset(file);
const directory = fileURLToPath(new URL("../output/editorial-assets/", import.meta.url));
await mkdir(directory, { recursive: true });
await writeFile(path.join(directory, digest), body, { flag: "wx" }).catch(async (error) => {
  if (error.code !== "EEXIST") throw error;
  if ((await readVisualAsset(path.join(directory, digest))).digest !== digest) throw error;
});
console.log(digest);
