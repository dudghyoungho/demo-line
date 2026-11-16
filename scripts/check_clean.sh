#!/usr/bin/env bash
# 공개 전 점검
# 저장소 "밖"에 둔 금지 패턴 목록으로 작업 트리, 파일 이름, git 히스토리 전체를 검사한다.
# 금지 패턴 목록은 그 자체가 회사 정보이므로 절대 저장소 안에 두지 않는다.
#
# 사용법:  PORTFOLIO_DENYLIST=~/private/denylist.txt ./scripts/check_clean.sh
#          (기본 경로: ~/.portfolio-denylist.txt)
# 목록 형식: 한 줄에 확장 정규식 하나, '#'으로 시작하는 줄은 주석
set -uo pipefail

LIST="${PORTFOLIO_DENYLIST:-$HOME/.portfolio-denylist.txt}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(git -C "$HERE" rev-parse --show-toplevel 2>/dev/null || (cd "$HERE/.." && pwd))"

if [[ ! -f "$LIST" ]]; then
  echo "금지 패턴 목록이 없습니다: $LIST" >&2; exit 2
fi
LIST_ABS="$(cd "$(dirname "$LIST")" && pwd)/$(basename "$LIST")"
if [[ "$LIST_ABS" == "$ROOT"/* ]]; then
  echo "중단: 금지 패턴 목록이 저장소 안에 있습니다. 저장소 밖으로 옮기십시오." >&2; exit 2
fi

PAT="$(mktemp)"; trap 'rm -f "$PAT"' EXIT
grep -vE '^[[:space:]]*(#|$)' "$LIST" > "$PAT"

fail=0
echo "== 1/3 파일 내용"
if grep -rniIE -f "$PAT" --exclude-dir=.git "$ROOT"; then fail=1; fi

echo "== 2/3 파일·폴더 이름"
if (cd "$ROOT" && find . -path ./.git -prune -o -print | grep -iE -f "$PAT"); then fail=1; fi

echo "== 3/3 git 히스토리 (지운 파일, 예전 커밋 포함)"
if git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
  if git -C "$ROOT" log -p --all --no-color | grep -niE -f "$PAT"; then fail=1; fi
  if git -C "$ROOT" log --all --format='%an %ae %s' | grep -niE -f "$PAT"; then fail=1; fi
else
  echo "(git 저장소가 아니어서 건너뜀)"
fi

echo "== 이미지는 직접 확인하십시오: 스크린샷 안의 글자와 메타데이터는 이 검사로 잡히지 않습니다."
if [[ $fail -eq 0 ]]; then echo "통과: 금지 패턴 0건"; else echo "실패: 위 항목을 제거한 뒤 다시 실행하십시오." >&2; fi
exit $fail
