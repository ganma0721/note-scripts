#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const JOB_RUNNER = path.join(__dirname, 'note-job-runner.js');
const args = parseArgs(process.argv.slice(2));

const queueRoot = path.resolve(args['queue-dir'] || path.join(ROOT_DIR, 'queue'));
const inboxDir = path.join(queueRoot, 'inbox');
const processingDir = path.join(queueRoot, 'processing');
const doneDir = path.join(queueRoot, 'done');
const failedDir = path.join(queueRoot, 'failed');
const resultsDir = path.join(queueRoot, 'results');

for (const directory of [inboxDir, processingDir, doneDir, failedDir, resultsDir]) {
  fs.mkdirSync(directory, { recursive: true });
}
let isProcessing = false;

async function main() {
  if (args.watch) {
    const intervalMs = Number(args.interval || 10000);
    process.stdout.write(`Watching ${inboxDir} every ${intervalMs}ms\n`);
    await processAvailableJobs();
    setInterval(() => {
      processAvailableJobs().catch(error => {
        process.stderr.write(`${error.stack || error.message}\n`);
      });
    }, intervalMs);
    return;
  }

  await processAvailableJobs();
}

async function processAvailableJobs() {
  if (isProcessing) {
    return;
  }
  isProcessing = true;

  try {
    const files = fs.readdirSync(inboxDir)
      .filter(file => file.endsWith('.json'))
      .sort();

    if (files.length === 0) {
      process.stdout.write('No pending jobs\n');
      return;
    }

    for (const file of files) {
      await processJob(file);
      if (!args.watch) {
        break;
      }
    }
  } finally {
    isProcessing = false;
  }
}

async function processJob(fileName) {
  const sourceFile = path.join(inboxDir, fileName);
  const workingFile = path.join(processingDir, fileName);
  const resultFile = path.join(resultsDir, `${path.basename(fileName, '.json')}.result.json`);

  fs.renameSync(sourceFile, workingFile);
  process.stdout.write(`Processing ${fileName}\n`);

  const child = spawnSync(process.execPath, [
    JOB_RUNNER,
    `--job-file=${workingFile}`,
    `--result-file=${resultFile}`,
  ], {
    cwd: ROOT_DIR,
    env: process.env,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  if (child.stdout) {
    process.stdout.write(child.stdout);
  }
  if (child.stderr) {
    process.stderr.write(child.stderr);
  }

  const destinationDir = child.status === 0 ? doneDir : failedDir;
  fs.renameSync(workingFile, path.join(destinationDir, fileName));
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

main().catch(error => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exit(1);
});
