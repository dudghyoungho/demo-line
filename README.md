# DEMO LINE
가상 충전 라인에서 설비 데이터가 MES 실적이 되는 과정의 오류를 탐지·복구·검증하는 학습 프로젝트

## 진행 상태
| 단계 | 내용 | 상태 |
| --- | --- | --- |
| Phase 0 | 기초 학습, 저장소·점검 환경 | 진행 중 |
| S1 | 주소·해석 오류 탐지 | 예정 (12월) |
| S2 | 끊김·재시작 복구 | 예정 (1월) |
| S4 | MES 허가와 PLC 보호 분리 검증 | 예정 (2월) |

## 저장소 원칙
- 회사·고객사 자료 없음. 모든 설비·데이터는 가상
- 커밋마다 금지어 점검(.githooks), 공개 전 전체 점검(scripts/check_clean.sh)

## 폴더
- docs/log: 학습 기록 · docs/tests: 시험표 · scripts, .githooks: 점검 도구
    
## 점검 훅 켜기 (새로 클론했을 때)
git config core.hooksPath .githooks