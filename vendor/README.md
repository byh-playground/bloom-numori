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
| `checkOneToOneQueue`, `findOneToOneRoom` | 자동 매칭 | 대기 여부 조회, 두 플레이어에게 매치 전용 방 배정 |
| `createGuestProfile`, `formatGuestDisplayTag`, `exchangeGuestProfiles` | 대전 닉네임 | 게스트 표시 정보 저장과 P2P 교환 |
| `registerPwa`, `buildPwa` | `pwa.js`, `tools/pwa.mjs` | 설치 프롬프트 연동, 매니페스트·아이콘·공유 이미지·서비스 워커 생성 |

수식 검증, 자원 차감, 소환, 병종 상성은 넘모리 도메인에 둔다. 공용 기능의 선택 기준은 [BLOOM Reference AI-021](https://github.com/byh-playground/bloom-reference/blob/main/rules/ai-development.md#module-first)에 따른다.

## 코어 번들 재현

기준은 GameKit 0.69.3의 [소스 `92f8d790`](https://github.com/byh-playground/bloom-gamekit/tree/92f8d7907baf11fd66f280fa56eb73f1ec9c5617)와 [배포 커밋 `2e01f216`](https://github.com/byh-playground/bloom-gamekit/tree/2e01f216b3bfac6ccd545fba0064d79e7280635e)이다. 소스·배포 커밋과 배포 매니페스트 해시는 [tools/gamekit-release.mjs](../tools/gamekit-release.mjs) 한 곳에서 관리한다.

두 커밋을 보유한 GameKit 체크아웃에 `npm ci`로 잠긴 esbuild를 설치한 뒤 넘모리 폴더에서 실행한다.

```sh
node tools/vendor-gamekit-core.mjs ../bloom-gamekit --check
```

갱신은 릴리스 핀을 바꾸고 `--check`를 빼서 실행한다. 코어·물리·전송·PWA가 한 번에 재생성되며, 배포 모듈은 공식 매니페스트의 SHA-256을 확인한다. 코어는 소스의 공개 API만 `NumoriGameKit` 전역으로 노출하고, 배포 파일은 직접 수정하지 않는다.

표시 계층은 GameKit의 공개 스키마와 `capture`/`frame` 계약을 사용한다. 경기 규칙과 네트워크 watermark 정책은 넘모리가 소유하며, 공통 모듈에 게임별 분기를 추가하지 않는다.

## 전송 번들

전송 번들은 공용 `transport.js` 배포 파일을 그대로 가져와 사용하는 공개 API만 클래식 스크립트 전역 `NumoriGameKitTransport`로 연결한다. 방 연결과 `RTCDataChannel`은 브라우저 창에 둔다. GameKit 공통 패킷 브리지가 같은 대전 프로토콜을 Worker의 경기 권위로 중계한다.

`network.js`는 공용 매처에 게임 코드 `numori`, 방 호환 버전, 수식 모드를 전달한다. 매처가 배정한 네임스페이스와 방 코드는 해당 대전에만 쓰고 친구 초대는 기존 `bloom-numori` 네임스페이스를 유지한다. 두 경로 모두 실제 경기와 게스트 표시 정보 교환은 WebRTC 앱 채널에서 진행한다.

## 단일 시뮬레이션 권위

`simulation-runtime.mjs` 한 곳이 싱글·1대1 경기의 기존 `NumoriMatch`를 실행한다. 같은 10 TPS, 주문·워터마크·체크포인트·캠페인 진행 규칙을 두 경로에 적용한다. GameKit Simulation Host가 SAB Worker, Transferable Worker, inline을 환경에 맞게 선택한다. 메인에는 입력·편집기·읽기 전용 조회·보간·렌더·오디오·스토리지 투영만 남긴다. 렌더 레인의 바이트는 표시 모델과 HUD 값만 담으며 경기 복구나 전투 판정에 쓰이지 않는다.

`python pack.py`로 내보낸 단일 HTML은 같은 Runtime Module을 Blob으로 담고 GameKit inline adapter를 사용한다. 단일 파일도 별도 시뮬레이션을 구현하지 않는다.

## PWA

코어와 같은 배포 커밋의 생성기와 매니페스트를 사용한다. Pages 준비 단계에서 공용 `buildPwaRelease`로 게시본의 JS·CSS 요청에 릴리스 키와 무결성 해시를 생성한다. 작업용 `index.html`과 `pack.py`의 단일 HTML은 변환하지 않는다.


## 전장 GPU 배치

넘모리는 GameKit의 `VectorContext.beginFrame/endFrame`으로 프레임을 열고 닫는다. 지형 타일, 건물, 병력의 리그 파츠, 투사체와 효과는 공유 아틀라스의 영역을 참조한다. `gpu-batch.js`는 제출 순서를 보존한 채 파츠당 60바이트(변환, UV, 아틀라스 번호, 색상)를 저장하고, `WebGLDevice.draw`로 사각형 인스턴스를 일괄 제출한다. 아틀라스는 2048×1024 RGBA 텍스처 1장(8 MiB)에서 시작해 필요한 만큼 늘린다. 서로 다른 아틀라스를 같은 드로우에서 샘플링한다.

`?debug=1&gpuBatch=vector`는 같은 좌표와 그림으로 GameKit의 공개 `VectorContext.drawQuads` 배치를 비교하는 경로이다. `?debug=1&gpuBatch=single`은 쿼드마다 제출해 배치 전 드로우콜을 측정한다. 출시 기본값은 인스턴스 배치다. 쌀콩팡은 GPU 포즈 채널로 리그를 평가하는 경로도 사용한다. 넘모리의 근거리 관절은 게임 동작 시간에 맞춰 계산한 파츠 행렬을 GPU에 전송하고, 원거리 및 밀집 병력은 공용 자세 이미지를 참조한다. `drawCalls`와 `instancedDrawCalls`는 실제 GameKit 장치 카운터이며, `quads`는 그 프레임에 제출한 인스턴스 수이다.

### 전투 접촉 솔버

`gamekit-core.js`의 마지막 어댑터는 배포 커밋의 `geometry.js`와 `contact-solver.js`를 `NumoriPhysicsSDK` 전역으로 노출한다. 원본 배포 모듈은 `vendor/preview-physics/`에 보관한다. 생성 스크립트가 공개 API를 클래식 스크립트로 감싸 단일 HTML에서도 읽을 수 있게 한다.
