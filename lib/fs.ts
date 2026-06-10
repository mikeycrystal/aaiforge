// Shared filesystem utilities used by the CLI and extractor.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Recursively walk a directory, yielding absolute paths of all files. */
export function walkDir(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      results.push(...walkDir(p));
    } else {
      results.push(p);
    }
  }
  return results;
}
