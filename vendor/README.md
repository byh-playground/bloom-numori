# 넘모리에서 사용하는 BLOOM GameKit

단일 HTML에 포함할 GameKit 런타임을 이 폴더에 보관한다. `python pack.py`는 체크인된 파일을 읽으므로 배포 파일을 조립하거나 싱글플레이를 실행할 때 GameKit 체크아웃이나 외부 CDN이 필요하지 않다.

## 공용 기능과 게임 규칙

| 공개 API | 사용처 | 소유하는 동작 |
| --- | --- | --- |
| `createLoop` | 게임 화면 | 10TPS 고정 시뮬레이션, 60FPS 계열 RAF, 대기와 따라잡기 |
| `PresentationRuntime`, `RenderObject` | `presentation.js` | 표시 시계, 필드별 보간, 지연된 생성·제거 수명 |
| `tickTime` | 전투·매치 | ms 주기의 정수 누적, 공격 나머지 이월, 프로토콜 틱 경계 환산 |
| `UniformGrid` | 전장 시뮬레이션 | 적 탐색·충돌 후보의 결정적 공간 질의 |
| `statelessRandom` | 전장 시뮬레이션 | 전투 시드와 개체 ID로부터 재현 가능한 값 산출 |
| `SeededPRNG` | 채집 경제 | 숫자·연산 기호의 광산별 난수 스트림 |
| `CameraViewport`, `OrthographicProjection` | 전장 표시 | 카메라와 월드·화면 좌표의 변환 |
| `WebGLDevice`, `VectorContext`, `TextureAtlasArray` | 전장 렌더러 | WebGL 2 프레임, 버퍼·아틀라스, 인스턴스 드로우 및 장치 복구 |
| `createNostrRoom` | 1대1 방 | 4자리 채널의 피어 발견과 WebRTC 앱 채널 |
| `registerPwa`, `buildPwa` | `pwa.js`, `tools/pwa.mjs` | 설치 프롬프트 연동, 매니페스트·아이콘·공유 이미지·서비스 워커 생성 |

수식 검증, 자원 차감, 소환, 병종 상성은 넘모리 도메인에 둔다. 공용 기능의 선택 기준은 [BLOOM Reference AI-021](https://github.com/byh-playground/bloom-reference/blob/main/rules/ai-development.md#module-first)에 따른다.

## 코어 번들 재현

기준 소스는 [bloom-gamekit `3a20ff1a`](https://github.com/byh-playground/bloom-gamekit/tree/3a20ff1a7b087df984525a841c66a4837bfdcf3c)이다. `gamekit-core.js`에는 위 표의 루프·보간·시간·공간·난수·카메라·렌더링 API를 `NumoriGameKit` 전역으로 노출한다. 생성 스크립트가 체크아웃의 Git 객체에서 정확한 커밋을 읽고 그 커밋의 package-lock에 고정된 esbuild 0.28.2로 묶는다. 난수 API는 대응하는 구현 파일에서 가져와 사용하지 않는 코덱 초기화를 제외한다.

해당 커밋을 보유한 GameKit 체크아웃에 `npm ci`로 도구를 설치한 뒤 넘모리 폴더에서 실행한다. 아래의 체크아웃 위치는 자신의 경로로 바꾼다.

```sh
node tools/vendor-gamekit-core.mjs ../bloom-gamekit --check
```

갱신할 때는 스크립트의 `sourceCommit`과 이 문서의 기준 소스를 바꾸고 `--check` 없이 다시 생성한다. 물리 모듈을 덧붙이기 전 코어 본체의 SHA-256은 `a73ee8a2d49c6c202af38eef415d490d88c185c4b6e848ad8af809aecc6597ab`이다.

표시 계층은 GameKit의 공개 스키마와 `capture`/`frame` 계약을 사용한다. 경기 규칙과 네트워크 watermark 정책은 넘모리가 소유하며, 공통 모듈에 게임별 분기를 추가하지 않는다.

## 전송 번들

전송 번들은 기존 소스 `9dd41e95f8064dc6c96f057d66f35ca9e9d690b4`의 [배포 아티팩트](https://github.com/byh-playground/bloom-gamekit/blob/10b27d8ea7f816586e41973d37d4bd2a01cc8755/transport.js)를 유지한다. 설치 및 생성 정보는 전송 어댑터와 함께 제공된다. 넘모리 0.20의 10TPS 경기 호환 식별자는 게임의 `network.js`와 `match-session.js`가 관리한다.

## PWA

[GameKit 0.67.3 배포 커밋 `3538dc46`](https://github.com/byh-playground/bloom-gamekit/tree/3538dc46a909c4d785464423041b72c9b797246c)의 `pwa.js`, `pwa-build.mjs`, `manifest.json`의 원본 바이트를 각각 `pwa.js`, `pwa-build.mjs`, `pwa-dist-manifest.json`에 보관한다. 생성기는 고정된 매니페스트 SHA-256과 두 번들의 SHA-256을 확인한 후 실행한다.


## 전장 GPU 배치

넘모리는 GameKit의 `VectorContext.beginFrame/endFrame`으로 프레임을 열고 닫는다. 지형 타일, 건물, 병력의 리그 파츠, 투사체와 효과는 공유 아틀라스의 영역을 참조한다. `gpu-batch.js`는 제출 순서를 보존한 채 파츠당 60바이트(변환, UV, 아틀라스 번호, 색상)를 저장하고, `WebGLDevice.draw`로 사각형 인스턴스를 일괄 제출한다. 아틀라스는 2048×1024 RGBA 텍스처 1장(8 MiB)에서 시작해 필요한 만큼 늘린다. 서로 다른 아틀라스를 같은 드로우에서 샘플링한다.

`?debug=1&gpuBatch=vector`는 같은 좌표와 그림으로 GameKit의 공개 `VectorContext.drawQuads` 배치를 비교하는 경로이다. `?debug=1&gpuBatch=single`은 쿼드마다 제출해 배치 전 드로우콜을 측정한다. 출시 기본값은 인스턴스 배치다. 쌀콩팡은 GPU 포즈 채널로 리그를 평가하는 경로도 사용한다. 넘모리의 근거리 관절은 게임 동작 시간에 맞춰 계산한 파츠 행렬을 GPU에 전송하고, 원거리 및 밀집 병력은 공용 자세 이미지를 참조한다. `drawCalls`와 `instancedDrawCalls`는 실제 GameKit 장치 카운터이며, `quads`는 그 프레임에 제출한 인스턴스 수이다.

### 전투 접촉 솔버

`gamekit-core.js`의 마지막 어댑터는 쌀콩팡과 동일한 고정 GameKit dist `10b27d8ea7f816586e41973d37d4bd2a01cc8755`의 `geometry.js`, `contact-solver.js`를 클래식 스크립트로 노출한다. 원본 배포 모듈은 `vendor/preview-physics/`에 보관하며, 생성 스크립트가 그대로 감싸므로 기존 단일 HTML 패키징도 유지된다. `NumoriPhysicsSDK`는 이 모듈의 공개 API만 제공한다.
