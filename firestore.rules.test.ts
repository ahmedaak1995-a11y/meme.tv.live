import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules enforces default-deny, verified admin email, and zero secrets', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email == 'ahmed\.aak\.1995@gmail\.com'/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /function hasNoSecrets\(data\)/);
  assert.match(rules, /!\('xApiKey' in data\)/);
  assert.match(rules, /!\('passwordHash' in data\)/);
  assert.match(rules, /match \/users\/\{userId\}\/favorites\/\{channelId\}/);
  assert.match(rules, /resource\.data\.userId == request\.auth\.uid/);
  assert.match(rules, /match \/config\/public/);
  assert.match(rules, /match \/config\/admin/);
});

test('firebase-blueprint.json stays valid JSON and defines all core collections', () => {
  const raw = fs.readFileSync(BLUEPRINT_PATH, 'utf8');
  const bp = JSON.parse(raw) as {
    firestore?: Record<string, unknown>;
    entities?: Record<string, unknown>;
  };
  assert.ok(bp.entities && bp.firestore);
  for (const col of [
    '/config/public',
    '/config/admin',
    '/channelOverrides/{channelId}',
    '/customChannels/{channelId}',
    '/extraServers/{channelId}',
    '/beinStatus/{channelId}',
    '/users/{userId}/favorites/{channelId}',
  ]) {
    assert.ok(col in bp.firestore!, `missing blueprint path: ${col}`);
  }
});
