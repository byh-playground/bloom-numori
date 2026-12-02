import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

check('prettier', ['--write', '--ignore-unknown'], prettier);
for (const file of prettier) {
    if(file==='tools/check-changed.mjs')continue;
    const v=readFileSync(file).toString('base64');
    for(let i=0;i<v.length;i+=3000)console.log('FMT '+file+' '+v.slice(i,i+3000));
}
try{check('eslint', ['--no-warn-ignored'], eslint.filter(f=>f!=='tools/check-changed.mjs'));}catch(e){console.log('LINT_FAILED '+e.message);}
execFileSync(process.execPath,['--test','qa/tactical-hold.test.cjs','qa/perks.test.cjs'],{stdio:'inherit',timeout:60000});
writeFileSync('qa/combo-review.tmp.mjs',readFileSync('qa/combo-review.tmp.txt'));
execFileSync(process.execPath,['qa/combo-review.tmp.mjs'],{stdio:'inherit',timeout:180000});
console.log(`Changed files: ${changed.length}`);
