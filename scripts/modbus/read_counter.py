
import argparse
import sys
from datetime import datetime

from pymodbus.client import ModbusTcpClient


def combine_counter(register_hi, register_lo):
    high = register_hi << 16
    result = high | register_lo
    return result


def parse_args():
    parser = argparse.ArgumentParser(
        description="DEMO LINE 32비트 카운터 읽기 클라이언트"
    )
    parser.add_argument(
        "--host", default="127.0.0.1",
        help="PLC IP 주소 (기본값: 127.0.0.1)"
    )
    parser.add_argument(
        "--port", type=int, default=502,
        help="Modbus TCP 포트 (기본값: 502)"
    )
    parser.add_argument(
        "--unit-id", type=int, default=1,
        help="Modbus Unit ID (기본값: 1)"
    )
    parser.add_argument(
        "--start", "--address", dest="address",
        type=int, default=0,
        help="시작 프로토콜 주소 (기본값: 0)"
    )
    parser.add_argument(
        "--timeout", type=float, default=3.0,
        help="통신 타임아웃 초 (기본값: 3.0)"
    )
    parser.add_argument(
        "--word-order",
        choices=["hi-lo", "lo-hi"],
        default="hi-lo",
        help="32비트 워드 순서 (기본값: hi-lo)"
    )
    return parser.parse_args()


def main():
    args = parse_args()

    client = ModbusTcpClient(
        host=args.host,
        port=args.port,
        timeout=args.timeout,
        retries=0,
    )

    try:
        # 1. TCP 연결
        if not client.connect():
            print("연결 실패: TCP 서버에 접속할 수 없습니다.", file=sys.stderr)
            return 1

        # 2. 입력 레지스터 4개 읽기 (FC04)
        result = client.read_input_registers(
            address=args.address,
            count=4,
            device_id=args.unit_id,
        )

        # 3. Modbus 예외 응답
        if result.isError():
            print(f"Modbus 예외 응답: {result}", file=sys.stderr)
            return 2

        # 4. 응답 길이 검증
        registers = result.registers
        if len(registers) != 4:
            raise ValueError(
                f"레지스터 개수 오류: 예상 4개, 실제 {len(registers)}개"
            )

        # 5. 레지스터 추출
        fixed_value = registers[0]
        heartbeat = registers[1]
        first_word = registers[2]
        second_word = registers[3]

        # 6. 32비트 카운터 결합
        if args.word_order == "hi-lo":
            counter = combine_counter(first_word, second_word)
        else:
            counter = combine_counter(second_word, first_word)

        # 7. ISO 8601 시각 및 한 줄 출력
        timestamp = datetime.now().astimezone().isoformat(
            timespec="seconds"
        )

        print(
            f"{timestamp} "
            f"fixed={fixed_value} "
            f"heartbeat={heartbeat} "
            f"raw=[{first_word},{second_word}] "
            f"counter={counter}"
        )

        return 0

    except Exception as e:
        print(
            f"통신 또는 데이터 처리 오류: {type(e).__name__}: {e}",
            file=sys.stderr,
        )
        return 1

    finally:
        client.close()


if __name__ == "__main__":
    sys.exit(main())
