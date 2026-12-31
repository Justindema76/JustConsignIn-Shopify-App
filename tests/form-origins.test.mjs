import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import config from '../react-router.config.js';

// Without this every save in the app's own pages fails with "Bad Request".
test('forms from the live app address are accepted', () => {
  const live = readFileSync(new URL('../shopify.app.toml', import.meta.url), 'utf8').match(/application_url = "https:\/\/([^"]+)"/)[1];
  assert.ok(config.allowedActionOrigins.includes(live));
});
