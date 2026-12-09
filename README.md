# 넘모리

수식을 풀어 병력을 출격시키고 상대 진영을 공략하는 수학 전략 게임입니다. 연산 학습과 실시간 전술을 결합해 자신의 수준에 맞춰 플레이할 수 있습니다.

**[바로 플레이](https://byh-playground.github.io/bloom-numori/)** · [BLOOM PLAYGROUND](https://byh-playground.github.io/bloom-world/playground/)

## 플레이 화면

![넘모리 실제 플레이](docs/media/gameplay.gif)

## 주요 특징

- 덧셈·구구단·자유 사칙연산을 선택하는 AI 대전과 친구와의 1대1 대전
- 기초 연산부터 벡터·행렬까지 이어지는 단계별 캠페인
- 정답을 활용한 병력 생산·합성·연구와 전선 관리
- 권장 나이와 진행 단계에 따른 학습 난이도 안내

## 오프닝

첫 **게임 시작**에서 도형 계곡의 두 진영이 맞붙는 약 15초 오프닝을 재생합니다. 건너뛰어도 같은 모드 메뉴로 이동하며, 이후에는 타이틀 상단 ▶에서 다시 볼 수 있습니다. 컷신의 미니 병사 연출은 실제 소환 규칙을 바꾸지 않습니다.

## 플레이 방법

캠페인 또는 대전을 선택한 뒤 수식을 완성해 병력을 준비하고 출격시킵니다. 온라인 대전은 방 코드를 공유해 참가합니다.

PC와 모바일 브라우저에서 실행합니다. 온라인 대전에는 인터넷 연결이 필요합니다.

## 로컬 실행

저장소 루트에서 다음 명령을 실행하고 터미널에 표시된 주소 또는 `http://localhost:8000/`을 엽니다.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

게임은 별도 번들 없이 원본 HTML과 모듈을 HTTP 서버에서 읽습니다.

## 관련 문서

- [외부 모듈 안내](vendor/README.md)
- [개발 지침](AGENTS.md)
- [이전 README 기록](docs/readme-archive.md)
- [공통 개발 규칙](https://github.com/byh-playground/bloom-reference)
