#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const JOB_RUNNER = path.join(__dirname, 'note-job-runner.js');
const args = parseArgs(process.argv.slice(2));

const host = args.host || process.env.NOTE_BRIDGE_HOST || '127.0.0.1';
const port = Number(args.port || process.env.NOTE_BRIDGE_PORT || 8787);
const token = args.token || process.env.NOTE_BRIDGE_TOKEN || '';
const queueDir = path.resolve(args['queue-dir'] || path.join(ROOT_DIR, 'queue', 'bridge'));
const requestsDir = path.join(queueDir, 'requests');
const resultsDir = path.join(queueDir, 'results');
const logsDir = path.join(queueDir, 'logs');

for (const directory of [requestsDir, resultsDir, logsDir]) {
  fs.mkdirSync(directory, { recursive: true });
}

const server = http.createServer(async (req, res) => {
  try {
    if (!authorize(req)) {
      respondJson(res, 401, { ok: false, error: 'Unauthorized' });
      return;
    }

    const url = new URL(req.url, `http://${req.headers.host || `${host}:${port}`}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      respondJson(res, 200, { ok: true, host, port });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/jobs') {
      const payload = await readJsonBody(req);
      const jobId = payload.job_id || payload.jobId || crypto.randomUUID();
      const requestFile = path.join(requestsDir, `${sanitizeFilename(jobId)}.json`);
      const resultFile = path.join(resultsDir, `${sanitizeFilename(jobId)}.result.json`);

      writeJson(requestFile, payload);

      if (url.searchParams.get('async') === '1' || payload.async === true) {
        runDetached(requestFile, resultFile, jobId);
        respondJson(res, 202, {
          ok: true,
          jobId,
          status: 'queued',
          resultPath: resultFile,
        });
        return;
      }

      const result = runSync(requestFile, resultFile);
      respondJson(res, 200, {
        ok: true,
        jobId,
        status: 'completed',
        result,
      });
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/jobs/')) {
      const jobId = sanitizeFilename(url.pathname.slice('/jobs/'.length));
      const resultFile = path.join(resultsDir, `${jobId}.result.json`);
      const requestFile = path.join(requestsDir, `${jobId}.json`);

      if (fs.existsSync(resultFile)) {
        respondJson(res, 200, JSON.parse(fs.readFileSync(resultFile, 'utf8')));
        return;
      }

      if (fs.existsSync(requestFile)) {
        respondJson(res, 200, { ok: true, jobId, status: 'pending' });
        return;
      }

      respondJson(res, 404, { ok: false, error: 'Job not found', jobId });
      return;
    }

    respondJson(res, 404, { ok: false, error: 'Not found' });
  } catch (error) {
    respondJson(res, 500, { ok: false, error: error.message });
  }
});

server.listen(port, host, () => {
  process.stdout.write(`note bridge server listening on http://${host}:${port}\n`);
});

function authorize(req) {
  if (!token) {
    return true;
  }
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  return bearer === token || req.headers['x-note-bridge-token'] === token;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(new Error('JSON body を解析できませんでした'));
      }
    });
    req.on('error', reject);
  });
}

function runSync(requestFile, resultFile) {
  const child = spawnSync(process.execPath, [
    JOB_RUNNER,
    `--job-file=${requestFile}`,
    `--result-file=${resultFile}`,
  ], {
    cwd: ROOT_DIR,
    env: process.env,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  if (child.stderr) {
    process.stderr.write(child.stderr);
  }

  if (child.status !== 0) {
    throw new Error(`job runner failed (status=${child.status})`);
  }

  return JSON.parse(fs.readFileSync(resultFile, 'utf8'));
}

function runDetached(requestFile, resultFile, jobId) {
  const logFile = path.join(logsDir, `${sanitizeFilename(jobId)}.log`);
  const logFd = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, [
    JOB_RUNNER,
    `--job-file=${requestFile}`,
    `--result-file=${resultFile}`,
  ], {
    cwd: ROOT_DIR,
    env: process.env,
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();
}

function respondJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function sanitizeFilename(value) {
  return String(value).replace(/[^a-zA-Z0-9._-]+/g, '-');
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
