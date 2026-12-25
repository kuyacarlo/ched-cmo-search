// Node-only helper to load the vendored BetterGov ODP OpenAPI schema from
// disk. The Worker imports the same JSON directly as a module.
import { readFileSync } from 'node:fs';

export const ODP_SCHEMA_PATH = new URL('../odp-openapi.json', import.meta.url);

export function loadOdpSchema(path = ODP_SCHEMA_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}
