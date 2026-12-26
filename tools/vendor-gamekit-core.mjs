/** Rebuild all vendored GameKit files from immutable upstream git objects. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { distTag, sourceCommit, distCommit, manifestSHA256 } from './gamekit-release.mjs';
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
const tag = 'refs/tags/' + distTag;
const taggedCommit = execFileSync('git', ['-C', checkout, 'rev-parse', tag + '^{commit}'], {
    encoding: 'utf8',
}).trim();
if (taggedCommit !== distCommit)
    throw new Error('Unexpected GameKit distribution commit for ' + distTag);
function readDist(file) {
    return execFileSync('git', ['-C', checkout, 'show', tag + ':' + file]);
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const manifestBytes = readDist('manifest.json');
if (sha256(manifestBytes) !== manifestSHA256) {
    throw new Error('GameKit distribution manifest differs from the pinned release.');
}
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
import { createLoop, FramePacer } from './modules/simloop/index.js';
import { angleDelta } from './modules/input/index.js';
import { UniformGrid } from './modules/spatial/index.js';
import { ByteBuffer, SeededPRNG, statelessRandom } from './modules/deterministic/utilities.js';
import { tickTime } from './modules/deterministic/tick-time.js';
import { createValueCodec } from './modules/deterministic/value-codec.js';
import { PresentationRuntime, RenderObject } from './modules/interpolation/index.js';
import { CameraViewport, OrthographicProjection } from './modules/camera/index.js';
import { WebGLDevice, VectorContext, TextureAtlasArray } from './modules/rendering/index.js';

globalThis.NumoriGameKit = Object.freeze({
    createLoop, FramePacer, angleDelta, UniformGrid, ByteBuffer, createValueCodec, SeededPRNG, statelessRandom, tickTime, PresentationRuntime, RenderObject,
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
const transport = await esbuild.build({
    stdin: {
        contents: `export {
            createNostrRoom, createNostrSignaler, checkOneToOneQueue, findOneToOneRoom,
            createGuestProfile, exchangeGuestProfiles, formatGuestDisplayTag,
        } from 'gamekit-transport';`,
        sourcefile: 'numori-gamekit-transport.js',
    },
    plugins: [
        {
            name: 'pinned-transport',
            setup(build) {
                build.onResolve({ filter: /^gamekit-transport$/ }, () => ({
                    path: 'transport.js',
                    namespace: 'gamekit',
                }));
                build.onLoad({ filter: /^transport\.js$/, namespace: 'gamekit' }, () => ({
                    contents: readVerifiedDist('transport.js'),
                    loader: 'js',
                }));
            },
        },
    ],
    bundle: true,
    format: 'iife',
    globalName: 'NumoriGameKitTransport',
    platform: 'browser',
    target: 'es2022',
    legalComments: 'inline',
    write: false,
    banner: { js: '// Generated from GameKit dist ' + distCommit + '. See vendor/README.md.' },
});
const outputs = [
    ['gamekit-transport.js', Buffer.from(transport.outputFiles[0].text)],
    ...physics.map(({ file, bytes }) => ['preview-physics/' + file, bytes]),
    ['simulation-host.js', readVerifiedDist('simulation-host.js')],
    ['simulation-host-worker.js', readVerifiedDist('simulation-host-worker.js')],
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
