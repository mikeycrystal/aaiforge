// Shared filesystem utilities used by the CLI and extractor.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Recursively walk a directory, yielding absolute paths of all files.
 *  Directories whose name is in `skip` are not entered. */
export function walkDir(dir: string, skip: Set<string> = new Set(["node_modules", ".git", "dist"])): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      if (skip.has(entry)) continue;
      results.push(...walkDir(p, skip));
    } else {
      results.push(p);
    }
  }
  return results;
}
