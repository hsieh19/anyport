import { describe, it, expect } from 'vitest';
import { ProtocolType, FrameCheckResult } from '@shared/types/protocol.types';
import { ModbusRtuAdapter, ModbusFunctionCode } from '../ModbusRtuAdapter';
import { ModbusTcpAdapter } from '../ModbusTcpAdapter';
import { appendCRC16, verifyCRC16 } from '../crc16';

describe('ModbusRtuAdapter', () => {
  const adapter = new ModbusRtuAdapter();

  it('encodes FC03 read holding registers with CRC', () => {
    const frame = adapter.encode({
      protocol: ProtocolType.MODBUS_RTU,
      slaveAddress: 1,
      functionCode: ModbusFunctionCode.READ_HOLDING_REGISTERS,
      startAddress: 0,
      quantity: 2,
    });
    expect(Array.from(frame)).toEqual([0x01, 0x03, 0x00, 0x00, 0x00, 0x02, 0xc4, 0x0b]);
  });

  it('encodes FC10 write multiple registers and checks FC10 response frame', () => {
    const reqFrame = adapter.encode({
      protocol: ProtocolType.MODBUS_RTU,
      slaveAddress: 1,
      functionCode: ModbusFunctionCode.WRITE_MULTIPLE_REGISTERS,
      startAddress: 10,
      values: [0x1234, 0xabcd],
    });
    expect(Array.from(reqFrame.slice(0, 11))).toEqual([
      0x01, 0x10, 0x00, 0x0a, 0x00, 0x02, 0x04, 0x12, 0x34, 0xab, 0xcd,
    ]);
    expect(verifyCRC16(reqFrame)).toBe(true);

    const respFrame = appendCRC16(new Uint8Array([0x01, 0x10, 0x00, 0x0a, 0x00, 0x02]));
    expect(adapter.checkFrame(respFrame)).toBe(FrameCheckResult.COMPLETE);
  });

  it('decodes normal FC03 response and checks frame', () => {
    const rx = appendCRC16(new Uint8Array([0x01, 0x03, 0x04, 0x00, 0x64, 0x00, 0xc8]));
    expect(adapter.checkFrame(rx.slice(0, 4))).toBe(FrameCheckResult.INCOMPLETE);
    expect(adapter.checkFrame(rx)).toBe(FrameCheckResult.COMPLETE);

    const decoded = adapter.decode(rx);
    expect(decoded?.success).toBe(true);
    expect(decoded?.slaveAddress).toBe(1);
    expect(decoded?.functionCode).toBe(3);
    expect(decoded?.registers).toEqual([100, 200]);
  });

  it('decodes exception response properly', () => {
    const errRx = appendCRC16(new Uint8Array([0x01, 0x83, 0x02]));
    expect(adapter.checkFrame(errRx)).toBe(FrameCheckResult.COMPLETE);
    const decoded = adapter.decode(errRx);
    expect(decoded?.success).toBe(false);
    expect(decoded?.isException).toBe(true);
    expect(decoded?.functionCode).toBe(3);
    expect(decoded?.exceptionCode).toBe(2);
    expect(decoded?.error).toBe('非法数据地址');
  });
});

describe('ModbusTcpAdapter', () => {
  it('preview does not mutate transactionId while encode increments it', () => {
    const adapter = new ModbusTcpAdapter();
    const cmd = {
      protocol: ProtocolType.MODBUS_RTU as const,
      slaveAddress: 1,
      functionCode: ModbusFunctionCode.READ_HOLDING_REGISTERS,
      startAddress: 0,
      quantity: 1,
    };

    const p1 = adapter.preview(cmd);
    const p2 = adapter.preview(cmd);
    expect(Array.from(p1.slice(0, 2))).toEqual([0x00, 0x01]);
    expect(Array.from(p2.slice(0, 2))).toEqual([0x00, 0x01]);

    const real1 = adapter.encode(cmd);
    const real2 = adapter.encode(cmd);
    expect(Array.from(real1.slice(0, 2))).toEqual([0x00, 0x01]);
    expect(Array.from(real2.slice(0, 2))).toEqual([0x00, 0x02]);
  });

  it('decodes TCP read response and exception response', () => {
    const adapter = new ModbusTcpAdapter();
    const rx = new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x00, 0x05, 0x01, 0x03, 0x02, 0x01, 0xf4]);
    expect(adapter.checkFrame(rx)).toBe(FrameCheckResult.COMPLETE);
    const res = adapter.decode(rx);
    expect(res?.success).toBe(true);
    expect(res?.registers).toEqual([500]);

    const errRx = new Uint8Array([0x00, 0x02, 0x00, 0x00, 0x00, 0x03, 0x01, 0x86, 0x03]);
    const errRes = adapter.decode(errRx);
    expect(errRes?.success).toBe(false);
    expect(errRes?.isException).toBe(true);
    expect(errRes?.functionCode).toBe(6);
    expect(errRes?.exceptionCode).toBe(3);
  });
});
