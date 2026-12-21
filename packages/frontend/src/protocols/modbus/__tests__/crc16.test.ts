import { describe, it, expect } from 'vitest';
import { calculateCRC16, crcToBytes, verifyCRC16, appendCRC16 } from '../crc16';

describe('Modbus CRC-16', () => {
  it('computes standard CRC-16 for 01 03 00 00 00 02', () => {
    const payload = new Uint8Array([0x01, 0x03, 0x00, 0x00, 0x00, 0x02]);
    const crc = calculateCRC16(payload);
    expect(crc).toBe(0x0bc4);
    expect(Array.from(crcToBytes(crc))).toEqual([0xc4, 0x0b]);
  });

  it('appends and verifies CRC-16 round-trip', () => {
    const payload = new Uint8Array([0x01, 0x06, 0x00, 0x01, 0x00, 0x0a]);
    const frame = appendCRC16(payload);
    expect(frame.length).toBe(8);
    expect(verifyCRC16(frame)).toBe(true);

    // 篡改一个字节后校验应失败
    const corrupted = new Uint8Array(frame);
    corrupted[3] ^= 0xff;
    expect(verifyCRC16(corrupted)).toBe(false);
  });

  it('rejects frames shorter than 3 bytes', () => {
    expect(verifyCRC16(new Uint8Array([0x01, 0x03]))).toBe(false);
  });
});
