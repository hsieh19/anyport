export type MqttPayloadFormat = 'plaintext' | 'json' | 'hex' | 'base64';
export type MqttQoS = 0 | 1 | 2;
export type MqttProtocol = 'ws' | 'wss' | 'mqtt' | 'mqtts';
export type MqttConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface MqttSubscriptionItem {
  id: string;
  topic: string;
  qos: MqttQoS;
  color: string;
  alias?: string;
  subscribed: boolean;
}

export interface MqttConnectionProfile {
  id: string;
  name: string;
  protocol: MqttProtocol;
  host: string;
  port: number;
  path: string;
  clientId: string;
  username: string;
  password: string;
  keepalive: number;
  clean: boolean;
  protocolVersion: 4 | 5;
  bridgePort?: number;
  subscriptions: MqttSubscriptionItem[];
  createdAt: number;
  updatedAt: number;
}

export interface MqttMessageItem {
  id: string;
  connectionId: string;
  direction: 'rx' | 'tx';
  topic: string;
  payload: Uint8Array;
  qos: MqttQoS;
  retain: boolean;
  timestamp: number;
}

export interface MqttPublishHistoryItem {
  topic: string;
  payloadText: string;
  format: MqttPayloadFormat;
  qos: MqttQoS;
  retain: boolean;
  timestamp: number;
}
