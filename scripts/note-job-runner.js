#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const NOTE_EDIT_SCRIPT = path.join(__dirname, 'note-edit.js');
const DEFAULT_TMP_DIR = path.join(ROOT_DIR, 'tmp', 'note-jobs');

const args = parseArgs(process.argv.slice(2));

async function main() {
  const source = loadSource();
  const normalizedJob = normalizeJob(source.job);
  validateJob(normalizedJob);

  const jobId = normalizedJob.jobId || source.jobId || `note-job-${Date.now()}`;
  const workDir = path.join(args['work-dir'] ? path.resolve(args['work-dir']) : DEFAULT_TMP_DIR, sanitizeFilename(jobId));
  fs.mkdirSync(workDir, { recursive: true });

  const bodyFile = path.join(workDir, 'body.md');
  fs.writeFileSync(bodyFile, normalizedJob.body, 'utf8');

  const coverImagePath = await materializeAsset(normalizedJob.coverImage, workDir, 'cover');
  const inlineImagePath = await materializeAsset(normalizedJob.inlineImage, workDir, 'inline');

  const noteAction = normalizedJob.noteUrl ? 'edit' : 'create';
  const noteArgs = [`--action=${noteAction}`];
  if (noteAction === 'create') {
    noteArgs.push(`--title=${normalizedJob.title}`);
  } else {
    noteArgs.push(`--url=${normalizedJob.noteUrl}`);
  }
  noteArgs.push(`--body-file=${bodyFile}`);
  if (coverImagePath) {
    noteArgs.push(`--cover-image=${coverImagePath}`);
  }
  if (inlineImagePath) {
    noteArgs.push(`--image-file=${inlineImagePath}`);
  }

  const noteResult = runNoteEdit(noteArgs);
  const currentNoteUrl = pickFirstValue([
    noteResult.noteUrl,
    normalizedJob.noteUrl,
  ]);

  let publishResult = null;
  if (normalizedJob.publish && currentNoteUrl) {
    publishResult = runNoteEdit([
      '--action=publish',
      `--url=${currentNoteUrl}`,
    ]);
  }

  const result = {
    ok: true,
    jobId,
    sourceType: source.type,
    sourceLocation: source.location,
    sheetRow: normalizedJob.sheetRow || null,
    noteAction,
    noteUrl: currentNoteUrl || null,
    noteId: noteResult.noteId || null,
    published: Boolean(normalizedJob.publish),
    publishResult,
    title: normalizedJob.title,
    coverImagePath: coverImagePath || null,
    inlineImagePath: inlineImagePath || null,
    metadata: normalizedJob.metadata,
    noteResult,
  };

  if (args['result-file']) {
    writeJson(path.resolve(args['result-file']), result);
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

function loadSource() {
  if (args['job-file']) {
    const jobFile = path.resolve(args['job-file']);
    return {
      type: 'json',
      location: jobFile,
      jobId: path.basename(jobFile, path.extname(jobFile)),
      job: JSON.parse(fs.readFileSync(jobFile, 'utf8')),
    };
  }

  if (args['job-json']) {
    return {
      type: 'inline-json',
      location: 'argv',
      job: JSON.parse(args['job-json']),
    };
  }

  if (args['csv-file']) {
    const csvFile = path.resolve(args['csv-file']);
    const rows = parseCsv(fs.readFileSync(csvFile, 'utf8'));
    if (rows.length < 2) {
      throw new Error('CSV にヘッダー行とデータ行が必要です');
    }
    const requestedRow = Number(args.row || 2);
    if (!Number.isInteger(requestedRow) || requestedRow < 2) {
      throw new Error('--row は 2 以上の整数で指定してください');
    }
    const dataIndex = requestedRow - 1;
    const dataRow = rows[dataIndex];
    if (!dataRow) {
      throw new Error(`CSV の ${requestedRow} 行目が見つかりません`);
    }
    const headers = rows[0];
    const job = {};
    headers.forEach((header, index) => {
      if (!header) {
        return;
      }
      job[String(header).trim()] = dataRow[index] || '';
    });
    return {
      type: 'csv',
      location: csvFile,
      jobId: `csv-row-${requestedRow}`,
      job,
    };
  }

  throw new Error('入力がありません。--job-file, --job-json, --csv-file のいずれかを指定してください');
}

function normalizeJob(job) {
  const title = pickFirstValue([
    job.title,
    job.rewritten_title,
    job.note_title,
    job['リライトタイトル'],
    job.G,
  ]);
  const body = pickFirstValue([
    job.final_content,
    job.rewritten_markdown,
    job.body_markdown,
    job.body,
    job.content,
    job['最終本文'],
    job['リライト本文'],
    job.I,
    job.H,
  ]);
  const noteUrl = pickFirstValue([
    job.note_url,
    job.noteUrl,
    job.url,
  ]);
  const coverImage = pickFirstValue([
    job.cover_image_path,
    job.cover_image_url,
    job.eyecatch_path,
    job.eyecatch_url,
    job['アイキャッチ'],
    job.J,
  ]);
  const inlineImage = pickFirstValue([
    job.inline_image_path,
    job.inline_image_url,
    job.section_image_path,
    job.section_image_url,
    job['見出し画像'],
    job.K,
  ]);

  return {
    jobId: pickFirstValue([job.job_id, job.jobId]),
    sheetRow: pickFirstValue([job.sheet_row, job.sheetRow, job.row_number]),
    title,
    body,
    noteUrl,
    coverImage,
    inlineImage,
    publish: normalizeBoolean(pickFirstValue([
      job.publish,
      job.auto_publish,
      job.publish_to_note,
      job.note_publish,
    ])),
    metadata: {
      wpPostId: pickFirstValue([job.wp_post_id, job.post_id, job.id]),
      sourceUrl: pickFirstValue([job.source_url, job.wp_url, job.url]),
      category: pickFirstValue([job.category, job['カテゴリー']]),
    },
  };
}

function validateJob(job) {
  if (!job.title && !job.noteUrl) {
    throw new Error('title または noteUrl のどちらかが必要です');
  }
  if (!job.body) {
    throw new Error('本文が見つかりません。final_content / rewritten_markdown / body のいずれかを渡してください');
  }
}

function runNoteEdit(noteArgs) {
  const child = spawnSync(process.execPath, [NOTE_EDIT_SCRIPT, '--json', ...noteArgs], {
    cwd: ROOT_DIR,
    env: process.env,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  if (child.stderr) {
    process.stderr.write(child.stderr);
  }

  const payload = parseLastJsonLine(child.stdout || '');
  if (!payload) {
    throw new Error(`note-edit.js の JSON 出力を解析できませんでした: ${child.stdout || '(empty stdout)'}`);
  }
  if (child.status !== 0 || !payload.ok) {
    throw new Error(payload.error || `note-edit.js が異常終了しました (status=${child.status})`);
  }
  return payload.result || {};
}

async function materializeAsset(value, workDir, label) {
  if (!value) {
    return null;
  }

  const trimmed = String(value).trim();
  if (!trimmed) {
    return null;
  }

  if (!looksLikeUrl(trimmed)) {
    const localPath = path.resolve(trimmed);
    if (!fs.existsSync(localPath)) {
      throw new Error(`${label} 画像ファイルが見つかりません: ${localPath}`);
    }
    return localPath;
  }

  const url = normalizeDownloadUrl(trimmed);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${label} 画像の取得に失敗しました: ${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.startsWith('image/')) {
    throw new Error(`${label} 画像URLが画像を返しませんでした: ${contentType || 'unknown content-type'}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  const extension = extensionFromContentType(contentType);
  const filePath = path.join(workDir, `${label}${extension}`);
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

function normalizeDownloadUrl(url) {
  const driveFileId = extractDriveFileId(url);
  if (driveFileId) {
    return `https://drive.google.com/uc?export=download&id=${driveFileId}`;
  }
  return url;
}

function extractDriveFileId(url) {
  const directMatch = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (directMatch) {
    return directMatch[1];
  }
  const queryMatch = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryMatch) {
    return queryMatch[1];
  }
  return null;
}

function extensionFromContentType(contentType) {
  if (contentType.includes('png')) {
    return '.png';
  }
  if (contentType.includes('jpeg') || contentType.includes('jpg')) {
    return '.jpg';
  }
  if (contentType.includes('webp')) {
    return '.webp';
  }
  if (contentType.includes('gif')) {
    return '.gif';
  }
  return '.bin';
}

function parseLastJsonLine(stdout) {
  const lines = stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      return JSON.parse(lines[index]);
    } catch (_) {}
  }
  return null;
}

function normalizeBoolean(value) {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value == null) {
    return false;
  }
  const normalized = String(value).trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 'publish', '公開', '公開する'].includes(normalized);
}

function pickFirstValue(values) {
  for (const value of values) {
    if (value == null) {
      continue;
    }
    const normalized = String(value).trim();
    if (normalized) {
      return normalized;
    }
  }
  return '';
}

function looksLikeUrl(value) {
  return /^https?:\/\//i.test(value);
}

function sanitizeFilename(value) {
  return String(value).replace(/[^a-zA-Z0-9._-]+/g, '-');
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function parseArgs(argv) {
  const parsed = {};
  argv.forEach(arg => {
    const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
    if (!match) {
      return;
    }
    parsed[match[1]] = match[2] !== undefined ? match[2] : true;
  });
  return parsed;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let current = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      row.push(current);
      current = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') {
        index += 1;
      }
      row.push(current);
      rows.push(row);
      row = [];
      current = '';
      continue;
    }

    current += char;
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current);
    rows.push(row);
  }

  return rows.filter(columns => columns.some(column => String(column).trim() !== ''));
}

main().catch(error => {
  process.stderr.write(`${error.stack || error.message}\n`);
  if (args['result-file']) {
    writeJson(path.resolve(args['result-file']), {
      ok: false,
      error: error.message,
    });
  }
  process.exit(1);
});
