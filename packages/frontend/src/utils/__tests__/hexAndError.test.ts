import { describe, it, expect } from 'vitest';
import { bytesToHexSpaced, bytesToHexCompact, hexToBytes } from '../hex';
import { translateCommError } from '../errorTranslator';

describe('hex utilities', () => {
  it('formats bytes to spaced and compact hex strings', () => {
    const bytes = new Uint8Array([0x01, 0x0a, 0xff]);
    expect(bytesToHexSpaced(bytes)).toBe('01 0A FF');
    expect(bytesToHexCompact(bytes)).toBe('010AFF');
  });

  it('parses hex strings ignoring spaces and separators', () => {
    expect(Array.from(hexToBytes('01 a2:ff'))).toEqual([0x01, 0xa2, 0xff]);
  });
});

describe('errorTranslator', () => {
  it('translates common serial and network errors to Chinese diagnostics', () => {
    expect(translateCommError('ERROR: WebSocket connection error')).toContain('Anyport Bridge');
    expect(translateCommError('No port selected by the user')).toContain('未选择串口设备');
    expect(translateCommError('dial tcp 192.168.1.5:502: connectex: connection refused')).toContain('连接被拒绝');
  });
});
