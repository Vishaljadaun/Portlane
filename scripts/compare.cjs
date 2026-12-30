#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const {compareScans, summariseChanges, changeMarkdown} = require('../web/review.js');

function readScan(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const scan = parsed?.scan ?? parsed;
  const name = scan?.name || scan?.project;
  if (typeof name !== 'string' || !name.trim() || !Array.isArray(scan.findings) || !Array.isArray(scan.coverage)) {
    throw Error('Expected a Portlane export or API scan with file coverage.');
  }
  const paths = new Set();
  for (const f of scan.coverage) {
    if (!f || typeof f.path !== 'string' || !f.path || paths.has(f.path) ||
        !['Analyzed','Limited','Skipped','Unreadable'].includes(f.status)) {
      throw Error('Expected one coverage status per file.');
    }
    paths.add(f.path);
  }
  for (const f of scan.findings) {
    if (!f || !['title','path','category','excerpt'].every(key => typeof f[key] === 'string') ||
        !paths.has(f.path) || !Number.isSafeInteger(f.line) || f.line < 1) {
      throw Error('Invalid finding or missing coverage for its source file.');
    }
  }
  return {...scan, name};
}

function run(args) {
  const fail = args.includes('--fail-on-new-high');
  const files = args.filter(arg => arg !== '--fail-on-new-high');
  if (files.length !== 2 || files.some(f=>f.startsWith('--'))) {
    throw Error('Usage: node scripts/compare.cjs before.json after.json [--fail-on-new-high]');
  }
  const [before, after] = files.map(readScan);
  const rows = compareScans(before, after);
  process.stdout.write(changeMarkdown({before: before.name, after: after.name, rows}));
  return fail && summariseChanges(rows).priority ? 1 : 0;
}

try {
  process.exitCode = run(process.argv.slice(2));
} catch (error) {
  // JSON parser errors may quote user source. Do not print their contents in CI.
  console.error(error instanceof SyntaxError ? 'Invalid JSON report.' :
    error.code ? 'Could not read a report ('+error.code+').' : error.message);
  process.exitCode = 2;
}
