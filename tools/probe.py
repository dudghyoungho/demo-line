import argparse
import os
from pymodbus.client import ModbusTcpClient

parser = argparse.ArgumentParser(description="Modbus TCP register probe")
parser.add_argument(
        "--host", default= os.environ.get("DEMO_PLC_HOST", "127.0.0.1"),   # ← 변경
        help="PLC IP 주소 (기본값: 환경 변수 DEMO_PLC_HOST)"
    )
parser.add_argument("--port", type=int, default=502)
parser.add_argument("--address", type=int, default=0)
parser.add_argument("--count", type=int, default=2)
args = parser.parse_args()

client = ModbusTcpClient(args.host, port=args.port, timeout=3, retries=0)

try:
    if not client.connect():
        print("연결 실패: TCP 서버에 접속할 수 없습니다.")
    else:
        result = client.read_input_registers(
            address=args.address, count=args.count, device_id=1
        )
        if result.isError():
            print("Modbus 예외 응답:", result)
        else:
            print("읽은 레지스터:", result.registers)
except Exception as e:
    print("통신 오류:", type(e).__name__, str(e))
finally:
    client.close()