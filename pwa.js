import { preparePwaIsolationReload, registerPwa } from './vendor/pwa.js';

if (
    window.self === window.top &&
    window.isSecureContext &&
    /^https?:$/.test(location.protocol) &&
    !new URLSearchParams(location.search).has('debug')
) {
    const button = document.querySelector('#installGame');
    const pwa = registerPwa({
        serviceWorker: './sw.js',
        onError: (error) => console.warn('넘모리 PWA 등록 실패', error),
        onInstallable: () => {
            button.hidden = false;
        },
    });
    button.addEventListener('click', async () => {
        button.hidden = true;
        if (!pwa.installable) return;
        try {
            await pwa.install();
        } catch (error) {
            console.warn('넘모리 설치 창을 열지 못했습니다.', error);
        }
    });
    void preparePwaIsolationReload()
        .then((reload) => {
            const title = document.querySelector('#titleScreen');
            if (title && !title.hidden && !document.querySelector('dialog[open]') && reload?.()) {
                return;
            }
            if (!navigator.serviceWorker?.controller || !navigator.onLine) return;
            const warm = async () => {
                const { runtimeModuleUrl, workerUrl } = await import('./simulation-assets.js');
                await Promise.all(
                    [runtimeModuleUrl, workerUrl].map(async (url) => {
                        const response = await fetch(url);
                        if (!response.ok)
                            throw new Error(
                                `시뮬레이션 파일을 받지 못했습니다 (${response.status})`,
                            );
                    }),
                );
            };
            const cache = () =>
                void warm().catch((error) => console.warn('넘모리 오프라인 준비 실패', error));
            if (globalThis.requestIdleCallback) requestIdleCallback(cache, { timeout: 4000 });
            else setTimeout(cache, 0);
        })
        .catch((error) => console.warn('넘모리 공유 메모리 준비 실패', error));
    window.addEventListener('appinstalled', () => {
        button.hidden = true;
    });
}
