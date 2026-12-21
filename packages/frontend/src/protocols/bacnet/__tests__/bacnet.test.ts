import { describe, it, expect } from 'vitest';
import { getBacnetCrc8, getBacnetCrc16 } from '../bacnetCrc';
import { BacnetService } from '../BacnetService';
import { BacnetObjectType, BacnetPropertyIdentifier, BacnetPduType } from '../constants';

describe('BACnet CRC', () => {
  it('computes MS/TP Header CRC-8 and Data CRC-16 deterministically', () => {
    // Poll For Master: FrameType=01, Dest=01, Src=00, Len=00 00
    const header = new Uint8Array([0x01, 0x01, 0x00, 0x00, 0x00]);
    const crc8 = getBacnetCrc8(header);
    expect(crc8).toBeGreaterThanOrEqual(0);
    expect(crc8).toBeLessThanOrEqual(0xff);
    // 幂等校验
    expect(getBacnetCrc8(header)).toBe(crc8);

    const payload = new Uint8Array([0x01, 0x00, 0x10, 0x08]);
    const crc16 = getBacnetCrc16(payload);
    expect(crc16).toBeGreaterThanOrEqual(0);
    expect(crc16).toBeLessThanOrEqual(0xffff);
    expect(getBacnetCrc16(payload)).toBe(crc16);
  });
});

describe('BacnetService', () => {
  it('builds Who-Is and ReadProperty payloads', () => {
    expect(Array.from(BacnetService.createWhoIsPayload())).toEqual([0x01, 0x00, 0x10, 0x08]);

    const rp = BacnetService.createReadPropertyPayload(
      BacnetObjectType.AnalogInput,
      1,
      BacnetPropertyIdentifier.PresentValue,
      7
    );
    expect(rp[0]).toBe(0x01);
    expect(rp[1]).toBe(0x04);
    expect(rp[4]).toBe(7); // Invoke ID
    expect(rp[5]).toBe(0x0c); // ReadProperty service
  });

  it('parses I-Am device id from BACnet/IP frame', () => {
    // 81 0B 00 18 01 00 10 00 C4 02 00 00 7B (Device 123 = 0x7B)
    const hex = '810B001801001000C40200007B';
    expect(BacnetService.parseIAmDeviceId(hex)).toBe(123);
  });

  it('parses ComplexAck BitString StatusFlags accurately', () => {
    // BACnet/IP header (12 hex) + ComplexAck (30 01 0C) + ObjId + PropId(19 6F = 111 StatusFlags) + 3E 82 04 A0 3F
    // 0xA0 = 1010_0000, unusedBits=4 -> {true, false, true, false}
    const hex = '810A0015010030010C0C00000001196F3E8204A03F';
    const parsed = BacnetService.parseResponse(hex, {
      propId: BacnetPropertyIdentifier.StatusFlags.toString(),
    });
    expect(parsed?.pduType).toBe(BacnetPduType.ComplexAck);
    expect(parsed?.invokeId).toBe(1);
    expect(parsed?.data?.value).toBe('{true,false,true,false}');
  });

  it('parses ComplexAck Real PresentValue accurately', () => {
    // 44 41 C8 00 00 => Real 25.0
    const hex = '810A0015010030020C0C0000000119553E4441C800003F';
    const parsed = BacnetService.parseResponse(hex, {
      propId: BacnetPropertyIdentifier.PresentValue.toString(),
    });
    expect(parsed?.data?.value).toBe('25.0000');
  });
});
