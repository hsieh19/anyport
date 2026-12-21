import { describe, it, expect } from 'vitest';
import {
  encodeMqttPayload,
  decodeMqttPayload,
  formatJsonText,
  mqttTopicMatches,
} from '../mqttPayloadCodec';

describe('mqttPayloadCodec', () => {
  it('encodes and decodes plaintext, json, hex and base64 losslessly', () => {
    const raw = encodeMqttPayload('{"a":1}', 'json');
    expect(decodeMqttPayload(raw, 'plaintext').text).toBe('{"a":1}');
    expect(decodeMqttPayload(raw, 'json')).toEqual({
      text: '{\n  "a": 1\n}',
      isJsonValid: true,
    });

    const hexBytes = encodeMqttPayload('01 03 00 ff', 'hex');
    expect(Array.from(hexBytes)).toEqual([0x01, 0x03, 0x00, 0xff]);
    expect(decodeMqttPayload(hexBytes, 'hex').text).toBe('01 03 00 FF');

    const b64Text = decodeMqttPayload(hexBytes, 'base64').text;
    expect(Array.from(encodeMqttPayload(b64Text, 'base64'))).toEqual([0x01, 0x03, 0x00, 0xff]);
  });

  it('rejects malformed hex, base64 and json inputs', () => {
    expect(() => encodeMqttPayload('01 0Z', 'hex')).toThrow();
    expect(() => encodeMqttPayload('010', 'hex')).toThrow();
    expect(() => encodeMqttPayload('not-base64!!!', 'base64')).toThrow();
    expect(() => encodeMqttPayload('{bad json', 'json')).toThrow();
  });

  it('formats JSON pretty', () => {
    expect(formatJsonText('{"k":"v"}')).toBe('{\n  "k": "v"\n}');
  });

  it('matches MQTT wildcards (+ and #) according to specification', () => {
    expect(mqttTopicMatches('v1/stores/+/nodes/#', 'v1/stores/s1/nodes/n1/status')).toBe(true);
    expect(mqttTopicMatches('v1/stores/+/nodes/status', 'v1/stores/s1/nodes/status')).toBe(true);
    expect(mqttTopicMatches('v1/stores/+/nodes/status', 'v1/stores/s1/s2/nodes/status')).toBe(false);
    expect(mqttTopicMatches('#', '$SYS/broker/uptime')).toBe(false);
    expect(mqttTopicMatches('$SYS/#', '$SYS/broker/uptime')).toBe(true);
  });
});
