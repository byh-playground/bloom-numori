import { registerPwa } from './vendor/pwa.js';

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
    window.addEventListener('appinstalled', () => {
        button.hidden = true;
    });
}
