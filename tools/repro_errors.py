"""11/25 E·F 시험 실행기 — 수집 설정 '한 칸'만 바꿔 오류를 재현하고, 통신 장애를 따로 진단한다.

역할 분담 (학습 기록 AI 칸에 그대로 적는다)
- AI 골격: 설정 덮어쓰기 · 3회 반복 · 표 출력 · TCP 진단 (반복 골격, v1.3 8절 허용 범위)
- 직접: BASE의 주소·형·계수(11/24 README 노출 표에서), E-4 읽기 개수, 모든 예상값, 결과 해석

사용
  python tools/repro_errors.py base              # 정상 설정 1회 → 어제 C-1과 같은지
  python tools/repro_errors.py E                 # 정상 + E-1~E-4 각 3회 → 마크다운 표 출력
  python tools/repro_errors.py F --id F-1        # 런타임 정지 상태에서 (포트 502)
  python tools/repro_errors.py F --id F-2 --port 5020
"""
import argparse
import copy
import os
import socket
import sys
import time

from pymodbus.client import ModbusTcpClient

HOST = os.environ.get("DEMO_PLC_HOST", "127.0.0.1")   # 완료된 TODO: VM IP (probe.py와 같은 값)
PORT = 502
FUNC = "input"         # 11/18 결정대로 입력 레지스터(FC04). 보유 레지스터면 "holding"

# ─────────────────────────────────────────────────────────────
# 직접 채우기 ① 정상 수집 설정 — 11/24 README의 노출 표를 그대로 옮긴다
#   addr  : 프로토콜 주소 (0 기준)
#   dtype : "u16" 또는 "u32" (u32는 addr, addr+1 두 칸)
#   scale : 공학값 = 원시값 × scale
# ─────────────────────────────────────────────────────────────
BASE = {
    "start_offset": 0,        # 요청 시작 주소 보정 (E-1에서 +1)
    "word_order": "hi-lo",    # 32비트 워드 순서: 11/24에 내가 정한 것 ("hi-lo" / "lo-hi")
    "extra_count": 0,         # 읽기 개수 추가 (E-4에서 맵 밖까지)
    "fields": {
        "fixed":     {"addr": 0, "dtype": "u16", "scale": 1},     # TODO
        "heartbeat": {"addr": 1, "dtype": "u16", "scale": 1},     # TODO
        "counter":   {"addr": 2, "dtype": "u32", "scale": 1},     # TODO
        "state":     {"addr": 4, "dtype": "u16", "scale": 1},     # TODO 오늘 추가
        "scaled":    {"addr": 5, "dtype": "u16", "scale": 0.1},   # TODO 오늘 추가, 내 가상 계수
    },
}

# ─────────────────────────────────────────────────────────────
# 오류 = BASE에서 딱 한 칸만 바꾼 것. 원복은 필요 없다 (매번 BASE 사본에 덮어쓴다)
# ─────────────────────────────────────────────────────────────
ERRORS = {
    "E-1": ("시작 주소 +1 (40001/0 혼동)", {"start_offset": 1}),
    "E-2": ("스케일 계수 누락 (→ 1)",       {"fields.scaled.scale": 1}),
    "E-3": ("워드 순서 반대",               {"word_order": "lo-hi"}),   # TODO BASE가 lo-hi면 "hi-lo"로
    # TODO 직접: 슬레이브에 설정한 입력 레지스터 수를 넘기되, 요청 합계는 125 이하로
    "E-4": ("맵 밖까지 읽기",               {"extra_count": 20}),
}
REPEAT = 3


def apply(base, override):
    cfg = copy.deepcopy(base)
    for path, value in override.items():
        node = cfg
        *parents, last = path.split(".")
        for p in parents:
            node = node[p]
        node[last] = value
    return cfg


def span(cfg):
    fields = cfg["fields"].values()
    first = min(f["addr"] for f in fields)
    last = max(f["addr"] + (2 if f["dtype"] == "u32" else 1) for f in fields)
    return first, last - first


def decode(cfg, regs, first):
    out = {}
    for name, f in cfg["fields"].items():
        i = f["addr"] - first          # 수집기는 '설정상' 위치에서 꺼낸다 (실제로 밀렸는지 모른다)
        if f["dtype"] == "u32":
            a, b = regs[i], regs[i + 1]
            raw = (a << 16) | b if cfg["word_order"] == "hi-lo" else (b << 16) | a
        else:
            raw = regs[i]
        val = raw * f["scale"]
        out[name] = round(val, 6) if isinstance(val, float) else val
    return out


def read_once(client, cfg):
    first, count = span(cfg)
    start = first + cfg["start_offset"]
    count += cfg["extra_count"]
    reader = client.read_input_registers if FUNC == "input" else client.read_holding_registers
    try:
        rr = reader(start, count=count)
    except Exception as e:                       # 연결 끊김 등은 E가 아니라 F 계열
        return f"통신 오류: {type(e).__name__}"
    if rr.isError():
        code = getattr(rr, "exception_code", None)
        return f"예외 {code:02d}" if code is not None else f"오류 응답: {rr}"
    return decode(cfg, rr.registers, first)


def fmt(result):
    if isinstance(result, str):
        return result
    return " ".join(f"{k}={v}" for k, v in result.items())


def connect(host, port, timeout):
    client = ModbusTcpClient(host, port=port, timeout=timeout)
    if not client.connect():
        print(f"연결 실패: {host}:{port} — F 계열 문제다. 런타임·애플리케이션 실행 상태부터 확인", file=sys.stderr)
        sys.exit(1)
    return client


def run_base(args):
    client = connect(args.host, args.port, args.timeout)
    print("정상:", fmt(read_once(client, BASE)))
    client.close()


def run_e(args):
    client = connect(args.host, args.port, args.timeout)
    print(f"정상 기준: {fmt(read_once(client, BASE))}\n")
    print("| ID | 바꾼 칸 | 실제 1회 | 실제 2회 | 실제 3회 |")
    print("|----|--------|---------|---------|---------|")
    for eid, (label, override) in ERRORS.items():
        cfg = apply(BASE, override)
        runs = []
        for _ in range(REPEAT):
            runs.append(fmt(read_once(client, cfg)))
            time.sleep(1)                         # 하트비트가 움직이는 것도 함께 본다
        print(f"| {eid} | {label} | " + " | ".join(runs) + " |")
    client.close()


def run_f(args):
    t0 = time.monotonic()
    try:
        socket.create_connection((args.host, args.port), timeout=args.timeout).close()
        tcp = "연결됨"
    except ConnectionRefusedError:
        tcp = "거부(refused)"
    except (socket.timeout, TimeoutError):
        tcp = "타임아웃"
    except OSError as e:
        tcp = f"OSError {e.errno}"
    tcp_s = time.monotonic() - t0

    mb, mb_s = "-", 0.0
    if tcp == "연결됨":                           # TCP는 붙는데 Modbus가 답하지 않는 경우까지 나눈다
        t1 = time.monotonic()
        client = ModbusTcpClient(args.host, port=args.port, timeout=args.timeout)
        client.connect()
        mb = fmt(read_once(client, BASE))
        client.close()
        mb_s = time.monotonic() - t1
    print("| ID | 포트 | TCP 결과 | TCP 걸린 시간 | Modbus 결과 | Modbus 걸린 시간 |")
    print("|----|------|---------|--------------|------------|-----------------|")
    print(f"| {args.id} | {args.port} | {tcp} | {tcp_s:.2f}s | {mb} | {mb_s:.2f}s |")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="11/25 E·F 시험 실행기")
    ap.add_argument("mode", choices=["base", "E", "F"])
    ap.add_argument("--host", default=HOST)
    ap.add_argument("--port", type=int, default=PORT)
    ap.add_argument("--timeout", type=float, default=3.0)
    ap.add_argument("--id", default="F-?")
    a = ap.parse_args()
    {"base": run_base, "E": run_e, "F": run_f}[a.mode](a)