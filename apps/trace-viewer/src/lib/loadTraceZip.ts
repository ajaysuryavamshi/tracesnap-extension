import {
  ARCHIVE_PATHS,
  ActionEventSchema,
  ConsoleEventSchema,
  NetworkEventSchema,
  SessionManifestSchema,
} from '@tracesnap/trace-schema';
import { unzip } from 'fflate';
import { z } from 'zod';
import type { LoadedScreenshot, LoadedTrace, ParsedTraceArchive } from './types';

const decoder = new TextDecoder();

const ActionsArraySchema = z.array(ActionEventSchema);
const NetworkArraySchema = z.array(NetworkEventSchema);
const ConsoleArraySchema = z.array(ConsoleEventSchema);

function unzipAsync(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    unzip(bytes, (err, files) => {
      if (err) {
        reject(new Error(`Unable to read ZIP archive: ${err.message}`));
        return;
      }
      resolve(files);
    });
  });
}

function findEntry(
  files: Record<string, Uint8Array>,
  targetPath: string,
): Uint8Array | undefined {
  if (files[targetPath]) return files[targetPath];
  // Handle archives that accidentally wrap files in a single top-level folder
  const suffix = `/${targetPath}`;
  const matchedKey = Object.keys(files).find((k) => k.endsWith(suffix));
  return matchedKey ? files[matchedKey] : undefined;
}

function parseJsonEntry<T>(
  files: Record<string, Uint8Array>,
  path: string,
  schema: z.ZodType<T>,
  required: boolean,
  fallback: T,
): T {
  const entry = findEntry(files, path);
  if (!entry) {
    if (required) {
      throw new Error(`Invalid trace bundle: missing required file "${path}".`);
    }
    return fallback;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(decoder.decode(entry));
  } catch {
    throw new Error(`Invalid trace bundle: "${path}" is not valid JSON.`);
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const where = firstIssue?.path.join('.') || 'root';
    throw new Error(
      `Schema validation failed for "${path}" at ${where}: ${firstIssue?.message ?? 'invalid format'}`,
    );
  }
  return parsed.data;
}

export async function parseTraceZipBytes(
  bytes: Uint8Array,
  fileName = 'trace.zip',
): Promise<ParsedTraceArchive> {
  if (bytes.byteLength === 0) {
    throw new Error('The selected file is empty.');
  }

  const files = await unzipAsync(bytes);

  const manifest = parseJsonEntry(
    files,
    ARCHIVE_PATHS.manifest,
    SessionManifestSchema,
    true,
    undefined as never,
  );
  const actions = parseJsonEntry(
    files,
    ARCHIVE_PATHS.actions,
    ActionsArraySchema,
    false,
    [],
  ).sort((a, b) => a.timestamp - b.timestamp);
  const network = parseJsonEntry(
    files,
    ARCHIVE_PATHS.network,
    NetworkArraySchema,
    false,
    [],
  ).sort((a, b) => a.timestamp - b.timestamp);
  const consoleEvents = parseJsonEntry(
    files,
    ARCHIVE_PATHS.console,
    ConsoleArraySchema,
    false,
    [],
  ).sort((a, b) => a.timestamp - b.timestamp);

  const screenshotEntries = manifest.screenshots
    .map((meta) => {
      const entryBytes = findEntry(files, meta.path);
      return entryBytes ? { meta, bytes: entryBytes } : null;
    })
    .filter((item): item is { meta: typeof manifest.screenshots[number]; bytes: Uint8Array } =>
      Boolean(item),
    )
    .sort((a, b) => a.meta.timestamp - b.meta.timestamp);

  return {
    fileName,
    fileSizeBytes: bytes.byteLength,
    manifest,
    actions,
    network,
    console: consoleEvents,
    screenshotEntries,
  };
}

export async function loadTraceFromFile(file: File): Promise<LoadedTrace> {
  const buffer = await file.arrayBuffer();
  const parsed = await parseTraceZipBytes(new Uint8Array(buffer), file.name);

  const objectUrls: string[] = [];
  const screenshots: LoadedScreenshot[] = parsed.screenshotEntries.map(
    ({ meta, bytes }) => {
      const blob = new Blob([bytes as BlobPart], {
        type: meta.mimeType || 'image/webp',
      });
      const url = URL.createObjectURL(blob);
      objectUrls.push(url);
      return { meta, url, bytes };
    },
  );

  let disposed = false;
  return {
    fileName: parsed.fileName,
    fileSizeBytes: parsed.fileSizeBytes,
    manifest: parsed.manifest,
    actions: parsed.actions,
    network: parsed.network,
    console: parsed.console,
    screenshots,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    },
  };
}
