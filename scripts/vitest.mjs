// Starts Vitest with an upper-case Windows drive letter.
//
// Editors and terminals sometimes report the project folder as "c:\..." instead of
// "C:\...". Vitest then loads some files twice (once per spelling) and fails with
// "Vitest failed to find the runner". On other systems this changes nothing.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const upperDrive = (value) => value.replace(/^[a-z]:/, (drive) => drive.toUpperCase());

const cwd = upperDrive(process.cwd());
const vitestPackage = createRequire(path.join(cwd, "package.json")).resolve("vitest/package.json");
const vitestBin = upperDrive(path.join(path.dirname(vitestPackage), "vitest.mjs"));

const result = spawnSync(process.execPath, [vitestBin, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
process.exit(result.status ?? 1);
