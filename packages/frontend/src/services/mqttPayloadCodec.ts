import { bytesToHexSpaced, hexToBytes } from '@/utils/hex';
import type { MqttPayloadFormat } from '@/types/mqttClient';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: false });

/**
 * 将用户输入字符串按指定格式编码为原始字节数组
 */
export function encodeMqttPayload(input: string, format: MqttPayloadFormat): Uint8Array {
  if (format === 'hex') {
    const cleaned = input.replace(/\s+/g, '');
    if (cleaned.length > 0 && !/^[0-9a-fA-F]+$/.test(cleaned)) {
      throw new Error('HEX 格式包含非十六进制字符');
    }
    if (cleaned.length % 2 !== 0) {
      throw new Error('HEX 字符串长度必须为偶数');
    }
    return hexToBytes(cleaned);
  }

  if (format === 'base64') {
    try {
      const bin = atob(input.trim());
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    } catch {
      throw new Error('无效的 Base64 字符串');
    }
  }

  if (format === 'json') {
    const trimmed = input.trim();
    if (trimmed.length > 0) {
      try {
        JSON.parse(trimmed);
      } catch (err: any) {
        throw new Error(`JSON 语法错误: ${err?.message || '格式无效'}`);
      }
    }
    return textEncoder.encode(input);
  }

  return textEncoder.encode(input);
}

/**
 * 将原始字节数组按指定格式无损解码为展示文本
 */
export function decodeMqttPayload(bytes: Uint8Array, format: MqttPayloadFormat): { text: string; isJsonValid?: boolean } {
  if (format === 'hex') {
    return { text: bytesToHexSpaced(bytes) };
  }

  if (format === 'base64') {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]!);
    }
    return { text: btoa(bin) };
  }

  const rawText = textDecoder.decode(bytes);
  if (format === 'json') {
    try {
      const parsed = JSON.parse(rawText);
      return { text: JSON.stringify(parsed, null, 2), isJsonValid: true };
    } catch {
      return { text: rawText, isJsonValid: false };
    }
  }

  return { text: rawText };
}

/**
 * 格式化 JSON 输入文本
 */
export function formatJsonText(input: string): string {
  const parsed = JSON.parse(input);
  return JSON.stringify(parsed, null, 2);
}

/**
 * 标准 MQTT Topic 通配符匹配（支持 `+` 单层与 `#` 多层通配符）
 */
export function mqttTopicMatches(filter: string, topic: string): boolean {
  if (filter === topic) return true;
  if (!filter || !topic) return false;

  // MQTT 规范：通配符不匹配以 $ 开头的系统主题，除非 filter 显式以 $ 开头
  if (topic.startsWith('$') && !filter.startsWith('$')) {
    return false;
  }

  const filterLevels = filter.split('/');
  const topicLevels = topic.split('/');

  for (let i = 0; i < filterLevels.length; i++) {
    const f = filterLevels[i]!;
    if (f === '#') {
      return i === filterLevels.length - 1;
    }
    if (i >= topicLevels.length) {
      return false;
    }
    if (f !== '+' && f !== topicLevels[i]) {
      return false;
    }
  }

  return filterLevels.length === topicLevels.length;
}
