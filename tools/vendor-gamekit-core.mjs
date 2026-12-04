/** Rebuild the offline classic bundle from immutable GameKit git objects. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sourceCommit = 'ee9b747d5a403536dcdb35f6470ec3c29da112a1';
const distCommit = 'c864b689c0e9ee89470e842fff14b8660694ab21';
const checkout = process.argv[2];
const checkOnly = process.argv[3] === '--check';
if (!checkout || (process.argv[3] && !checkOnly) || process.argv.length > 4) {
    throw new Error('Usage: node tools/vendor-gamekit-core.mjs <GameKit checkout> [--check]');
}
function readPinned(file) {
    return execFileSync('git', ['-C', checkout, 'show', sourceCommit + ':' + file], {
        encoding: 'utf8',
    });
}
function readDist(file) {
    return execFileSync('git', ['-C', checkout, 'show', distCommit + ':' + file]);
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const manifestBytes = readDist('manifest.json');
const distManifest = JSON.parse(manifestBytes);
function readVerifiedDist(file) {
    const bytes = readDist(file);
    if (sha256(bytes) !== distManifest.modules.find((module) => module.file === file)?.sha256) {
        throw new Error('GameKit dist hash mismatch: ' + file);
    }
    return bytes;
}
const require = createRequire(pathToFileURL(resolve(checkout, 'package.json')));
const esbuild = require('esbuild');
const lock = JSON.parse(readPinned('package-lock.json'));
if (esbuild.version !== lock.packages['node_modules/esbuild'].version) {
    throw new Error('Use the esbuild version in the pinned GameKit package-lock.json.');
}
const entry = `
import { createLoop } from './modules/simloop/index.js';
import { UniformGrid } from './modules/spatial/index.js';
import { SeededPRNG, statelessRandom } from './modules/deterministic/utilities.js';
import { tickTime } from './modules/deterministic/tick-time.js';
import { PresentationRuntime, RenderObject } from './modules/interpolation/index.js';
import { CameraViewport, OrthographicProjection } from './modules/camera/index.js';
import { WebGLDevice, VectorContext, TextureAtlasArray } from './modules/rendering/index.js';

globalThis.NumoriGameKit = Object.freeze({
    createLoop, UniformGrid, SeededPRNG, statelessRandom, tickTime, PresentationRuntime, RenderObject,
    CameraViewport, OrthographicProjection, WebGLDevice, VectorContext, TextureAtlasArray,
});
`;
const result = await esbuild.build({
    stdin: { contents: entry, sourcefile: 'numori-gamekit-core.js', loader: 'js' },
    plugins: [
        {
            name: 'pinned-gamekit',
            setup(build) {
                build.onResolve({ filter: /^\.\.?\// }, ({ path, importer }) => ({
                    path: posix.normalize(posix.join(posix.dirname(importer), path)),
                    namespace: 'gamekit',
                }));
                build.onLoad({ filter: /.*/, namespace: 'gamekit' }, ({ path }) => ({
                    contents: readPinned(path),
                    loader: 'js',
                }));
            },
        },
    ],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    treeShaking: true,
    write: false,
    banner: {
        js:
            '// Generated from byh-playground/bloom-gamekit @ ' +
            sourceCommit +
            '. See vendor/README.md.',
    },
});
// Keep the two official dist modules unchanged in the review directory; wrap their named
// exports for the game's synchronous classic scripts and offline HTML pack.
function wrap(bytes) {
    const source = bytes.toString('utf8');
    const wrapped = source.replace(/export\s*\{([\s\S]*?)\};\s*$/, 'return {$1};');
    if (wrapped === source)
        throw new Error('Expected named exports in the GameKit physics bundle.');
    return wrapped;
}
const physics = ['geometry.js', 'contact-solver.js'].map((file) => ({
    file,
    bytes: readVerifiedDist(file),
}));
const core = result.outputFiles[0].text.replaceAll('\r\n', '\n');
const generated =
    core +
    '\n// Physics adapter generated from GameKit dist ' +
    distCommit +
    '.\n' +
    'globalThis.NumoriPhysicsSDK = Object.freeze({\n' +
    physics.map(({ bytes }) => '  ...(() => {\n' + wrap(bytes) + '\n  })(),\n').join('') +
    '});\n';
const outputs = [
    ...physics.map(({ file, bytes }) => ['preview-physics/' + file, bytes]),
    ['pwa.js', readVerifiedDist('pwa.js')],
    ['pwa-build.mjs', readVerifiedDist('pwa-build.mjs')],
    ['pwa-dist-manifest.json', manifestBytes],
    ['gamekit-core.js', Buffer.from(generated)],
];
for (const [file, bytes] of outputs) {
    const destination = new URL('../vendor/' + file, import.meta.url);
    if (checkOnly) {
        if (!(await readFile(destination)).equals(bytes))
            throw new Error('vendor/' + file + ' differs from the pinned source.');
    } else {
        await mkdir(new URL('.', destination), { recursive: true });
        await writeFile(destination, bytes);
    }
}
console.log(
    'GameKit source ' + sourceCommit + ', dist ' + distCommit + ', esbuild ' + esbuild.version,
);
console.log('Core SHA-256 (without physics adapter): ' + sha256(core));
