import { access, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const autoGlmDictationSourceId = 'autoglm:dictation' as const;
export const autoGlmHistoryKey = 'flow_usage_history_v1';

export interface TranscriptSourceItem {
  id: string;
  sourceId: typeof autoGlmDictationSourceId;
  text: string;
  metadata: {
    summary: string | null;
    timestamp: string | null;
    durationSeconds: number | null;
    words: number | null;
  };
}

interface AutoGlmDictationRecord {
  fullText: string;
  summary: string | null;
  timestamp: string | null;
  durationSeconds: number | null;
  words: number | null;
}

export function defaultAutoGlmHistoryPath(): string {
  return join(homedir(), 'Library', 'Preferences', 'com.zhipu.agent.plist');
}

export async function listAutoGlmDictations(path = defaultAutoGlmHistoryPath()): Promise<TranscriptSourceItem[]> {
  const rawHistory = await readAutoGlmHistoryValue(path);
  return parseAutoGlmDictationHistory(rawHistory);
}

export function parseAutoGlmDictationHistory(rawHistory: unknown): TranscriptSourceItem[] {
  const records = parseHistoryRecords(rawHistory);

  return records
    .map((record) => parseDictationRecord(record))
    .filter((record): record is AutoGlmDictationRecord => record !== null)
    .map((record) => ({
      id: buildAutoGlmDictationId(record),
      sourceId: autoGlmDictationSourceId,
      text: record.fullText,
      metadata: {
        summary: record.summary,
        timestamp: record.timestamp,
        durationSeconds: record.durationSeconds,
        words: record.words,
      },
    }));
}

async function readAutoGlmHistoryValue(path: string): Promise<unknown> {
  try {
    await access(path);
  } catch {
    return [];
  }

  const json = await readPlistJson(path);
  if (!isRecord(json)) return [];
  return json[autoGlmHistoryKey];
}

async function readPlistJson(path: string): Promise<unknown> {
  const plistJson = await readWithPlutil(path);
  if (plistJson !== null) return plistJson;

  try {
    const raw = await readFile(path, 'utf8');
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

async function readWithPlutil(path: string): Promise<unknown | null> {
  try {
    const { stdout } = await execFileAsync('plutil', ['-convert', 'json', '-o', '-', path], {
      maxBuffer: 50 * 1024 * 1024,
    });
    return JSON.parse(stdout) as unknown;
  } catch {
    return null;
  }
}

function parseHistoryRecords(rawHistory: unknown): unknown[] {
  const parsed = parseJsonString(rawHistory);
  return Array.isArray(parsed) ? parsed : [];
}

function parseDictationRecord(value: unknown): AutoGlmDictationRecord | null {
  if (!isRecord(value)) return null;
  if (value.kind !== 'dictation') return null;

  const fullText = readString(value.fullText)?.trim();
  if (!fullText) return null;

  return {
    fullText,
    summary: readString(value.summary),
    timestamp: normalizeTimestamp(value.timestamp),
    durationSeconds: readNumber(value.durationSeconds),
    words: readNumber(value.words),
  };
}

function parseJsonString(value: unknown): unknown {
  if (typeof value !== 'string') return value;

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return [];
  }
}

function normalizeTimestamp(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }
  return null;
}

function readString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildAutoGlmDictationId(record: AutoGlmDictationRecord): string {
  const timestamp = record.timestamp ?? 'unknown-time';
  return `${autoGlmDictationSourceId}:${timestamp}:${fnv1a32(record.fullText)}`;
}

function fnv1a32(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
