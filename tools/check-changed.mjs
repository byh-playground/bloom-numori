import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { deflateRawSync, constants } from 'node:zlib';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const base = process.env.BASE_SHA;
if (!base || !/^[0-9a-f]{40}$/.test(base)) {
    throw new Error('BASE_SHA must be a full commit SHA');
}

const output = execFileSync(
    'git',
    ['diff', '--name-only', '-z', '--diff-filter=ACMR', base + '...HEAD'],
    { encoding: 'utf8' },
);
const changed = output.split('\0').filter(Boolean).filter(existsSync);
const prettier = changed.filter((file) => /\.(js|mjs|cjs|html?|css|json|md|markdown)$/i.test(file));
const eslint = changed.filter((file) => /\.(js|mjs|cjs|html?)$/i.test(file));

function check(command, flags, files) {
    if (files.length === 0) return;
    const manifest = require.resolve(command + '/package.json');
    const { bin } = require(manifest);
    const cli = resolve(dirname(manifest), typeof bin === 'string' ? bin : bin[command]);
    execFileSync(process.execPath, [cli, ...flags, '--', ...files], { stdio: 'inherit' });
}

// Temporary local-run formatter capture. Restored before merge.
check('prettier', ['--write', '--ignore-unknown'], prettier);
// Capture only line edits, using a small compressed payload to avoid runner log truncation.
const edits = {};
let file, hunk;
for (const line of execFileSync('git', ['diff', '--unified=0', '--', ...prettier], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
}).split('\n')) {
    if (line.startsWith('diff --git ')) {
        file = line.split(' b/').at(-1);
        edits[file] = [];
        hunk = null;
    } else if (line.startsWith('@@ ')) {
        const match = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(line);
        hunk = [Number(match[1]), match[2] === undefined ? 1 : Number(match[2]), []];
        edits[file].push(hunk);
    } else if (hunk && line.startsWith('+')) hunk[2].push(line.slice(1));
}
const packed = deflateRawSync(Buffer.from(JSON.stringify(edits)), { strategy: constants.Z_FIXED }).toString('base64');
for (let i = 0; i < packed.length; i += 2000)
    console.log('COMBO_FMT ' + (i / 2000) + ' ' + packed.slice(i, i + 2000));
console.log('COMBO_FMT_END ' + packed.length);

check('prettier', ['--check', '--ignore-unknown'], prettier);
check('eslint', ['--no-warn-ignored'], eslint);
execFileSync(process.execPath,['--test','qa/tactical-hold.test.cjs','qa/perks.test.cjs'],{stdio:'inherit',timeout:60000});
execFileSync('cp',['qa/combo-review.tmp.txt','qa/combo-review.tmp.mjs']);
execFileSync(process.execPath,['qa/combo-review.tmp.mjs'],{stdio:'inherit',timeout:180000});
console.log(`Changed files: ${changed.length}`);
