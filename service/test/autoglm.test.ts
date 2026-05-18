import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  autoGlmDictationSourceId,
  listAutoGlmDictations,
  parseAutoGlmDictationHistory,
} from '../src/sources/autoglm.js';

const testDir = fileURLToPath(new URL('.', import.meta.url));
const sourceTestDir = fileURLToPath(new URL('../../test/', import.meta.url));

async function readFixture(name: string): Promise<string> {
  const testFilePath = join(testDir, 'fixtures', name);
  try {
    return await readFile(testFilePath, 'utf8');
  } catch (error) {
    if (!isNodeErrorWithCode(error, 'ENOENT')) throw error;
  }

  return readFile(join(sourceTestDir, 'fixtures', name), 'utf8');
}

function isNodeErrorWithCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

test('parses only successful AutoGLM dictation records and preserves metadata', () => {
  const items = parseAutoGlmDictationHistory([
    {
      kind: 'dictation',
      fullText: '今天想练习一下英语表达。',
      summary: '英语练习',
      timestamp: '2026-05-15 15:10:21',
      durationSeconds: 12.5,
      words: 11,
    },
    {
      kind: 'dictationFailure',
      summary: 'failed',
      timestamp: '2026-05-15 15:11:00',
    },
    {
      kind: 'dictation',
      fullText: '   ',
      timestamp: '2026-05-15 15:12:00',
    },
    {
      kind: 'dictation',
      fullText: 'Invalid timestamp should not crash.',
      timestamp: 9e15,
    },
  ]);

  assert.equal(items.length, 2);
  assert.equal(items[0]?.sourceId, autoGlmDictationSourceId);
  assert.equal(items[0]?.text, '今天想练习一下英语表达。');
  assert.deepEqual(items[0]?.metadata, {
    summary: '英语练习',
    timestamp: '2026-05-15 15:10:21',
    durationSeconds: 12.5,
    words: 11,
  });
  assert.match(items[0]?.id ?? '', /^autoglm:dictation:2026-05-15 15:10:21:/);
  assert.equal(items[1]?.metadata.timestamp, null);
});

test('parses AutoGLM history when the plist key value is a JSON string', () => {
  const items = parseAutoGlmDictationHistory(JSON.stringify([
    {
      kind: 'dictation',
      fullText: 'I want to explain this more clearly.',
      summary: 'Clear explanation',
      timestamp: '2026-03-24 17:32:42',
      durationSeconds: '8',
      words: '7',
    },
  ]));

  assert.equal(items.length, 1);
  assert.equal(items[0]?.text, 'I want to explain this more clearly.');
  assert.deepEqual(items[0]?.metadata, {
    summary: 'Clear explanation',
    timestamp: '2026-03-24 17:32:42',
    durationSeconds: 8,
    words: 7,
  });
});

test('listAutoGlmDictations is safe when AutoGLM plist is missing', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'typelearn-autoglm-missing-'));
  try {
    const items = await listAutoGlmDictations(join(tempDir, 'missing.plist'));
    assert.deepEqual(items, []);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('listAutoGlmDictations reads fixture JSON plist data without real local plist', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'typelearn-autoglm-fixture-'));
  try {
    const fixturePath = join(tempDir, 'com.zhipu.agent.plist');
    const fixture = await readFixture('autoglm-preferences.json');
    await writeFile(fixturePath, fixture, 'utf8');

    const items = await listAutoGlmDictations(fixturePath);

    assert.equal(items.length, 1);
    assert.equal(items[0]?.sourceId, 'autoglm:dictation');
    assert.equal(items[0]?.text, '帮我总结一下今天的会议。');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
