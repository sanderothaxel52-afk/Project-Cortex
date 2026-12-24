import path from 'node:path';

/**
 * Confines file paths strictly inside the configured base data directory.
 * Server-only helper (uses node:path).
 */
export function resolveConfinedPath(baseDir: string, relativeSegment: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(normalizedBase, relativeSegment);
  if (resolvedTarget !== normalizedBase && !resolvedTarget.startsWith(normalizedBase + path.sep)) {
    throw new Error('Attempted path escape outside local Cortex data directory.');
  }
  return resolvedTarget;
}
