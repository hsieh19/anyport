import { describe, it, expect } from 'vitest';
import {
  normalizeFuncCodes,
  getModbusOffset,
  encodeValue,
  applyWriteScale,
  applyReadScale,
  getExtendedValue,
  parseAutoValue,
} from '../modbusUtils';

describe('modbusUtils', () => {
  it('normalizes function codes from mixed formats', () => {
    expect(normalizeFuncCodes(['0x03', '16', 4, null])).toEqual([3, 16, 4]);
    expect(normalizeFuncCodes('0x06')).toEqual([6]);
  });

  it('normalizes 5-digit and 6-digit Modicon addresses safely', () => {
    expect(getModbusOffset(40001, 3)).toBe(1);
    expect(getModbusOffset(410001, 3)).toBe(10001);
    expect(getModbusOffset(30005, 4)).toBe(5);
    expect(getModbusOffset(10002, 2)).toBe(2);
    // FC01 下 10002 视为线圈大偏移而非 1xxxx 离散输入
    expect(getModbusOffset(10002, 1)).toBe(10002);
  });

  it('encodes and decodes float32 across all 4 byte orders', () => {
    const endians = ['ABCD', 'CDAB', 'BADC', 'DCBA'] as const;
    for (const endian of endians) {
      const regs = encodeValue('12.5', 'float32', endian);
      expect(regs.length).toBe(2);
      const decoded = getExtendedValue(regs, 0, 'float32', endian);
      expect(decoded).toBeCloseTo(12.5, 5);
    }
  });

  it('parses auto values with scale, mapping, string, bits and block', () => {
    expect(
      parseAutoValue({ data_type: 'uint16', scale: 0.1, unit: 'V' }, [2205], 0)
    ).toBe('220.5 V');

    expect(
      parseAutoValue({ data_type: 'uint16', mapping: { '1': '运行中' } }, [1], 0)
    ).toBe('运行中');

    expect(
      parseAutoValue({ data_type: 'string', count: 2 }, [0x4142, 0x4300], 0)
    ).toBe('ABC');

    expect(
      parseAutoValue(
        {
          data_type: 'bits',
          bit_fields: [
            { name: '故障', bit: 1, mapping: { '0': '正常', '1': '报警' } },
            { name: '运行', bit: 2, mapping: { '0': '停止', '1': '运行' } },
          ],
        },
        [0b10],
        0
      )
    ).toBe('[故障: 正常] [运行: 运行]');

    expect(
      parseAutoValue(
        {
          data_type: 'block',
          block_fields: [
            { name: '电压', offset: 0, data_type: 'uint16', scale: 0.1, unit: 'V' },
            { name: '状态', offset: 1, data_type: 'uint16', mapping: { '1': 'ON' } },
          ],
        },
        [2200, 1],
        0
      )
    ).toBe('[电压: 220 V] [状态: ON]');
  });

  it('applies symmetric write/read scale conversion safely', () => {
    const tempReg = { data_type: 'int16', scale: 0.1, unit: '℃' };
    expect(encodeValue(applyWriteScale('30', tempReg), 'int16')).toEqual([300]);
    expect(encodeValue(applyWriteScale('26.3', tempReg), 'int16')).toEqual([263]);
    expect(encodeValue(applyWriteScale('-5.5', tempReg), 'int16')).toEqual([(-55) & 0xFFFF]);
    expect(applyReadScale(263, tempReg)).toBe(26.3);
    expect(applyReadScale(-55, tempReg)).toBe(-5.5);

    // mapping、coil、string、scale=0/1 不应被缩放
    expect(applyWriteScale('1', { data_type: 'uint16', scale: 0.1, mapping: { '0': '关', '1': '开' } })).toBe('1');
    expect(applyWriteScale('1', { data_type: 'coil', scale: 0.1 })).toBe('1');
    expect(applyWriteScale('12', { data_type: 'uint16', scale: 0 })).toBe('12');
    expect(applyReadScale(1, { data_type: 'uint16', scale: 0.1, mapping: { '1': '开' } })).toBe(1);
  });
});
