import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestSHA256 } from './gamekit-release.mjs';
const vendor = new URL('../vendor/', import.meta.url);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const manifestBytes = await readFile(new URL('pwa-dist-manifest.json', vendor));
if (sha256(manifestBytes) !== manifestSHA256) {
    throw new Error('GameKit PWA distribution manifest differs from the pinned release');
}
const manifest = JSON.parse(manifestBytes);
for (const filename of ['pwa.js', 'pwa-build.mjs']) {
    const expected = manifest.modules.find(({ file }) => file === filename)?.sha256;
    if (sha256(await readFile(new URL(filename, vendor))) !== expected) {
        throw new Error(`vendor/${filename} differs from GameKit dist/${filename}`);
    }
}
const { buildPwa, buildPwaRelease, buildPwaSimulationAssets } = await import(
    new URL('pwa-build.mjs', vendor)
);
if (process.argv[2] === '--stage') {
    const out = resolve(process.argv[3]);
    const { build } = await import('esbuild');
    const entry = new URL('../simulation-runtime.mjs', import.meta.url);
    const runtime = await build({
        entryPoints: [fileURLToPath(entry)],
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        logLevel: 'silent',
    });
    async function pinned(file) {
        return {
            bytes: await readFile(new URL(file, vendor)),
            sha256: manifest.modules.find((module) => module.file === file)?.sha256,
        };
    }
    await buildPwaSimulationAssets({
        out,
        assetDirectory: 'pwa/simulation',
        entry: 'simulation-assets.js',
        runtime: runtime.outputFiles[0].contents,
        host: await pinned('simulation-host.js'),
        worker: await pinned('simulation-host-worker.js'),
    });
    const { buildBrowserRelease, verifyBrowserRelease } =
        await import('../.browser-kit/browser-build.mjs');
    const loader = await readFile(
        new URL('../.browser-kit/browser-loader.js', import.meta.url),
        'utf8',
    );
    await buildBrowserRelease({ outDir: out, build, loader, classic: true });
    await buildPwaRelease({
        html: join(out, 'index.html'),
        out,
        assetDirectories: [],
        check: false,
    });
    await verifyBrowserRelease({ outDir: out });
} else {
    await generatePwaArt();
}

async function generatePwaArt() {
    const { chromium } = await import('playwright');
    const executablePath = process.env.NUMORI_PWA_CHROMIUM;
    const root = fileURLToPath(new URL('..', import.meta.url));
    const out = await mkdtemp(join(tmpdir(), 'numori-pwa-'));
    const html = join(out, 'index.html');
    const indexPath = join(root, 'index.html');
    const source = await readFile(indexPath, 'utf8');
    const metadataBlock = /^ +<!-- bloom-pwa:start -->[\s\S]*?^ +<!-- bloom-pwa:end -->/m;
    const metadata = source.match(metadataBlock)?.[0];
    if (!metadata) throw new Error('index.html is missing its GameKit PWA metadata block.');

    try {
        // Asset generation owns the head metadata and PWA assets, not the authoring runtime HTML.
        // Cache keys and integrity attributes are only generated on the staged Pages artifact.
        await writeFile(html, '<head>\n' + metadata + '\n    </head>\n');
        for (const path of ['pwa', 'manifest.webmanifest', 'sw.js']) {
            await cp(join(root, path), join(out, path), { recursive: true });
        }
        const { changed } = await buildPwa({
            chromium: executablePath
                ? { launch: () => chromium.launch({ executablePath }) }
                : chromium,
            name: '넘모리',
            shortName: '넘모리',
            description:
                '사칙연산으로 목표 수를 맞혀 도형 병력을 소환하고 세 전선에서 싸우는 실시간 전략 게임입니다.',
            lang: 'ko',
            icon: join(root, 'assets/pwa-icon.svg'),
            share: join(root, 'assets/pwa-share.svg'),
            themeColor: '#173b30',
            backgroundColor: '#FDF6BC',
            startUrl: './',
            scope: './',
            crossOriginIsolation: true,
            siteUrl: 'https://byh-playground.github.io/bloom-numori/',
            html,
            out,
            check: process.argv.includes('--check'),
        });
        for (const path of changed) {
            if (path === 'index.html') {
                const rendered = (await readFile(html, 'utf8')).match(metadataBlock)?.[0];
                if (!rendered) throw new Error('GameKit did not generate the PWA metadata block.');
                await writeFile(
                    indexPath,
                    source.replace(metadataBlock, () => rendered),
                );
            } else {
                await cp(join(out, path), join(root, path));
            }
        }
        console.log(
            changed.length ? 'PWA files written: ' + changed.join(', ') : 'PWA files up to date',
        );
    } finally {
        await rm(out, { recursive: true, force: true });
    }
}
