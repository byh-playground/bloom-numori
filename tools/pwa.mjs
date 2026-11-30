import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const manifestSHA256 = '7573d75532e2eae0d8251c0aaff9a2d9e3e0001a9dc3fef25efacc47b85d8e60';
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
const { buildPwa } = await import(new URL('pwa-build.mjs', vendor));
const executablePath = process.env.NUMORI_PWA_CHROMIUM;
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const { changed } = await buildPwa({
    chromium: executablePath ? { launch: () => chromium.launch({ executablePath }) } : chromium,
    name: '넘모리',
    shortName: '넘모리',
    description:
        '사칙연산으로 목표 수를 맞혀 도형 병력을 소환하고 두 전선에서 싸우는 실시간 전략 게임입니다.',
    lang: 'ko',
    icon: 'assets/pwa-icon.svg',
    share: 'assets/pwa-share.svg',
    themeColor: '#173b30',
    backgroundColor: '#FDF6BC',
    startUrl: './',
    scope: './',
    siteUrl: 'https://byh-playground.github.io/bloom-numori/',
    html: 'index.html',
    out: '.',
    check: process.argv.includes('--check'),
});
console.log(changed.length ? 'PWA files written: ' + changed.join(', ') : 'PWA files up to date');
