
from pymodbus.client import ModbusTcpClient

# Windows VM의 IP 주소
HOST = "172.16.xxx.xxx"
PORT = 502

client = ModbusTcpClient(HOST, port=PORT, timeout=3)

try:
    if not client.connect():
        print("TCP 연결 실패")
    else:
        print("TCP 연결 성공")

        # FC03: Holding Register 읽기
        result = client.read_holding_registers(
        address = 1, #<-원래 여기가 0이었는데 1로 변경
        count = 3
        )
        if result.isError():
            print("Modbus 읽기 실패:", result)
        else:
            print("읽은 값:", result.registers)

except Exception as e:
    print("통신 오류:", e)

finally:
    client.close()