import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesContent = fs.readFileSync(rulesPath, 'utf8');

test('firestore.rules uses rules_version 2 and default-deny catch-all', () => {
  assert.match(rulesContent, /rules_version\s*=\s*'2';/);
  assert.match(rulesContent, /match\s+\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
});

test('news_articles allows public read/list only when status is published', () => {
  assert.match(rulesContent, /match\s+\/news_articles\/\{articleId\}/);
  assert.match(rulesContent, /allow get:\s*if isValidId\(articleId\)\s*&&\s*resource\.data\.status\s*==\s*'published';/);
  assert.match(rulesContent, /allow list:\s*if resource\.data\.status\s*==\s*'published';/);
});

test('news_articles strictly blocks all client create, update, and delete operations', () => {
  assert.match(rulesContent, /allow create, update, delete:\s*if false;/);
  assert.doesNotMatch(rulesContent, /allow\s+(write|create|update|delete)\s*:\s*if\s+true/);
});

test('isValidId restricts document IDs to safe characters and bounded length', () => {
  assert.match(rulesContent, /function isValidId\(id\)/);
  assert.match(rulesContent, /id\.size\(\)\s*<=\s*128/);
  assert.match(rulesContent, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
});
