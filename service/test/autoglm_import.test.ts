import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LearningStore } from '../src/store.js';
import { autoGlmDictationSourceId, type TranscriptSourceItem } from '../src/sources/autoglm.js';

async function withTempState(t: { after: (fn: () => Promise<void>) => void }): Promise<void> {
  const tempDir = await mkdtemp(join(tmpdir(), 'typelearn-autoglm-import-'));
  process.env.TYPELEARN_STATE_FILE = join(tempDir, 'state.json');
  t.after(async () => {
    delete process.env.TYPELEARN_STATE_FILE;
    await rm(tempDir, { recursive: true, force: true });
  });
}

function transcript(overrides: Partial<TranscriptSourceItem> = {}): TranscriptSourceItem {
  return {
    id: overrides.id ?? `${autoGlmDictationSourceId}:2026-05-15 15:10:21:test`,
    sourceId: autoGlmDictationSourceId,
    text: overrides.text ?? 'I has a voice note from AutoGLM.',
    metadata: overrides.metadata ?? {
      summary: 'Voice practice',
      timestamp: '2026-05-15 15:10:21',
      durationSeconds: 12.5,
      words: 7,
    },
  };
}

test('imports AutoGLM dictations as committed learning records with metadata', async (t) => {
  await withTempState(t);

  const store = new LearningStore();
  await store.init();
  await store.updateSettings({ baseUrl: '', apiKey: '', model: 'gpt-4.1-mini' });

  const result = await store.importTranscriptItems([transcript()]);

  assert.equal(result.sourceId, autoGlmDictationSourceId);
  assert.equal(result.imported.length, 1);
  assert.equal(result.skipped.length, 0);

  const record = store.listRecords()[0];
  assert.ok(record);
  assert.equal(record.externalId, `${autoGlmDictationSourceId}:2026-05-15 15:10:21:test`);
  assert.equal(record.sourceText, 'I has a voice note from AutoGLM.');
  assert.equal(record.sourceApp, autoGlmDictationSourceId);
  assert.equal(record.pipelineStage, 'committed');
  assert.equal(record.createdAt, new Date('2026-05-15 15:10:21').toISOString());
  assert.deepEqual(record.metadata?.transcript, {
    summary: 'Voice practice',
    timestamp: '2026-05-15 15:10:21',
    durationSeconds: 12.5,
    words: 7,
  });

  await new Promise((resolve) => setTimeout(resolve, 50));
  const processed = store.listRecords()[0];
  assert.equal(processed?.status, 'done');
  assert.equal(processed?.englishText, 'I has a voice note from AutoGLM.');

  const artifact = store.listArtifacts()[0];
  assert.equal(artifact?.id, processed?.id);
  assert.equal(artifact?.sourceText, 'I has a voice note from AutoGLM.');
  assert.equal(artifact?.suggestion, 'I have a voice note from AutoGLM.');
  assert.equal(artifact?.sourceApp, autoGlmDictationSourceId);
  assert.equal(artifact?.externalId, record.externalId);
  assert.equal(artifact?.createdAt, record.createdAt);
  assert.deepEqual(artifact?.metadata?.transcript, record.metadata?.transcript);
  assert.equal(artifact?.status, 'done');

  const digest = store.getDayDigest('2026-05-15');
  assert.deepEqual(digest.sourceRecordIds, [processed?.id]);
});

test('AutoGLM dictation import is idempotent and skips empty transcripts', async (t) => {
  await withTempState(t);

  const store = new LearningStore();
  await store.init();

  const item = transcript();
  const first = await store.importTranscriptItems([
    item,
    transcript({ id: `${autoGlmDictationSourceId}:empty`, text: '   ' }),
  ]);
  const second = await store.importTranscriptItems([item]);

  assert.equal(first.imported.length, 1);
  assert.deepEqual(first.skipped, [{ id: `${autoGlmDictationSourceId}:empty`, reason: 'empty' }]);
  assert.equal(second.imported.length, 0);
  assert.deepEqual(second.skipped, [{ id: item.id, reason: 'duplicate' }]);
  assert.equal(store.listRecords().filter((record) => record.externalId === item.id).length, 1);
});

test('imports AutoGLM dictations from a preference file path', async (t) => {
  await withTempState(t);

  const store = new LearningStore();
  await store.init();

  const fixture = JSON.stringify({
    flow_usage_history_v1: JSON.stringify([
      {
        kind: 'dictation',
        fullText: '帮我总结一下今天的会议。',
        summary: '会议总结',
        timestamp: '2026-05-01 09:30:00',
        durationSeconds: 6,
        words: 10,
      },
      { kind: 'dictationFailure', fullText: 'should not import' },
    ]),
  });
  const tempDir = await mkdtemp(join(tmpdir(), 'typelearn-autoglm-plist-'));
  const path = join(tempDir, 'com.zhipu.agent.plist');
  await writeFile(path, fixture, 'utf8');
  t.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const result = await store.importAutoGlmDictations(path);

  assert.equal(result.imported.length, 1);
  assert.equal(store.listRecords()[0]?.sourceApp, autoGlmDictationSourceId);
  assert.equal(store.listRecords()[0]?.sourceText, '帮我总结一下今天的会议。');
});
