/** Rebuild the offline classic bundle from immutable GameKit git objects. */
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sourceCommit = '3a20ff1a7b087df984525a841c66a4837bfdcf3c';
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
const destination = new URL('../vendor/gamekit-core.js', import.meta.url);
// Keep the two official dist modules unchanged in the review directory; wrap their named
// exports for the game's synchronous classic scripts and offline HTML pack.
const wrap = (source) =>
    source.replace(/export\\s*\\{([\\s\\S]*?)\\};\\s*$/, 'return {$1};').trimEnd();
const physics = await Promise.all(
    ['geometry.js', 'contact-solver.js'].map((file) =>
        readFile(new URL('../vendor/preview-physics/' + file, import.meta.url), 'utf8'),
    ),
);
const generated =
    result.outputFiles[0].text.replaceAll('\\r\\n', '\\n') +
    '\\n// Physics adapter generated from GameKit dist 10b27d8ea7f816586e41973d37d4bd2a01cc8755.\\n' +
    'globalThis.NumoriPhysicsSDK = Object.freeze({\\n  ...(() => {\\n' +
    wrap(physics[0]) +
    '\\n  })(),\\n  ...(() => {\\n' +
    wrap(physics[1]) +
    '\\n  })(),\\n});\\n';
if (checkOnly) {
    if ((await readFile(destination, 'utf8')).replaceAll('\r\n', '\n') !== generated) {
        throw new Error('vendor/gamekit-core.js differs from the pinned source.');
    }
} else {
    await mkdir(new URL('.', destination), { recursive: true });
    await writeFile(destination, generated);
}
console.log(
    'Verified GameKit @ ' +
        sourceCommit +
        ', esbuild ' +
        esbuild.version +
        ', ' +
        generated.length +
        ' characters',
);
