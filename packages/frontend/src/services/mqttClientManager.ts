import mqtt, { type MqttClient, type IClientOptions } from 'mqtt';
import type {
  MqttConnectionProfile,
  MqttConnectionStatus,
  MqttQoS,
} from '@/types/mqttClient';

export interface MqttManagerCallbacks {
  onStatusChange: (connId: string, status: MqttConnectionStatus, error?: string) => void;
  onMessage: (connId: string, topic: string, payload: Uint8Array, qos: MqttQoS, retain: boolean) => void;
}

/**
 * 通用 MQTT 多连接管理器
 * 支持浏览器直连 ws:// / wss:// 以及经由本地 Bridge (/mqtt-tcp) 隧道直连原生 mqtt:// / mqtts://
 */
export class MqttClientManager {
  private clients = new Map<string, MqttClient>();
  private callbacks: MqttManagerCallbacks;

  constructor(callbacks: MqttManagerCallbacks) {
    this.callbacks = callbacks;
  }

  private buildBrokerUrl(profile: MqttConnectionProfile): string {
    const host = profile.host.trim();
    const port = Number(profile.port) || 8084;

    if (profile.protocol === 'mqtt' || profile.protocol === 'mqtts') {
      const bridgePort = Number(profile.bridgePort) || 8081;
      const target = encodeURIComponent(`${host}:${port}`);
      const tlsParam = profile.protocol === 'mqtts' ? '&tls=1' : '';
      return `ws://127.0.0.1:${bridgePort}/mqtt-tcp?target=${target}${tlsParam}`;
    }

    const rawPath = (profile.path || '/mqtt').trim();
    const normPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    return `${profile.protocol}://${host}:${port}${normPath}`;
  }

  async connect(profile: MqttConnectionProfile): Promise<void> {
    if (!profile.host.trim()) {
      throw new Error('请填写 Broker 主机地址');
    }

    await this.disconnect(profile.id);
    this.callbacks.onStatusChange(profile.id, 'connecting');

    const brokerUrl = this.buildBrokerUrl(profile);
    const isTcpTunnel = profile.protocol === 'mqtt' || profile.protocol === 'mqtts';

    const options: IClientOptions = {
      clientId: profile.clientId.trim() || `anyport_${Date.now().toString(16)}`,
      username: profile.username || undefined,
      password: profile.password || undefined,
      keepalive: Number(profile.keepalive) || 60,
      clean: profile.clean,
      protocolVersion: profile.protocolVersion || 4,
      connectTimeout: 10000,
      reconnectPeriod: 4000,
    };

    const client = mqtt.connect(brokerUrl, options);
    this.clients.set(profile.id, client);

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (err) {
          this.clients.delete(profile.id);
          client.removeAllListeners();
          client.end(true);
          const msg =
            isTcpTunnel && (err.message.includes('WebSocket') || err.message.includes('ECONNREFUSED'))
              ? `连接原生 ${profile.protocol}:// 需要启动本地网桥 (anyport-bridge.exe / anyport.exe，端口 ${profile.bridgePort || 8081})`
              : err.message;
          this.callbacks.onStatusChange(profile.id, 'error', msg);
          reject(new Error(msg));
        } else {
          this.callbacks.onStatusChange(profile.id, 'connected');
          resolve();
        }
      };

      const timer = window.setTimeout(() => finish(new Error('MQTT 连接超时 (12s)')), 12000);

      client.once('connect', () => finish());
      client.once('error', (err) => finish(err instanceof Error ? err : new Error(String(err))));
      client.once('close', () => {
        if (!settled) {
          finish(
            new Error(
              isTcpTunnel
                ? `无法建立 TCP 隧道，请检查本地网桥 (端口 ${profile.bridgePort || 8081}) 与目标 Broker (${profile.host}:${profile.port})`
                : '连接已关闭，请检查地址、端口及凭据'
            )
          );
        }
      });

      client.on('message', (topic, payload, packet) => {
        const qos = ((packet as any)?.qos ?? 0) as MqttQoS;
        const retain = !!(packet as any)?.retain;
        this.callbacks.onMessage(profile.id, topic, new Uint8Array(payload), qos, retain);
      });
    });

    // 握手成功后绑定长连接生命周期事件
    client.on('reconnect', () => {
      this.callbacks.onStatusChange(profile.id, 'reconnecting');
    });
    client.on('connect', () => {
      this.callbacks.onStatusChange(profile.id, 'connected');
    });
    client.on('offline', () => {
      this.callbacks.onStatusChange(profile.id, 'disconnected');
    });
    client.on('error', (err) => {
      this.callbacks.onStatusChange(profile.id, 'error', err.message);
    });
  }

  async disconnect(connId: string): Promise<void> {
    const client = this.clients.get(connId);
    this.clients.delete(connId);
    if (client) {
      client.removeAllListeners();
      await new Promise<void>((resolve) => {
        client.end(true, {}, () => resolve());
      });
    }
    this.callbacks.onStatusChange(connId, 'disconnected');
  }

  async disconnectAll(): Promise<void> {
    const ids = Array.from(this.clients.keys());
    await Promise.all(ids.map((id) => this.disconnect(id)));
  }

  subscribe(connId: string, topic: string, qos: MqttQoS): Promise<void> {
    const client = this.clients.get(connId);
    if (!client || !client.connected) {
      return Promise.reject(new Error('当前未连接 Broker'));
    }
    return new Promise((resolve, reject) => {
      client.subscribe(topic, { qos }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  unsubscribe(connId: string, topic: string): Promise<void> {
    const client = this.clients.get(connId);
    if (!client || !client.connected) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      client.unsubscribe(topic, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  publish(connId: string, topic: string, payload: Uint8Array, qos: MqttQoS, retain: boolean): Promise<void> {
    const client = this.clients.get(connId);
    if (!client || !client.connected) {
      return Promise.reject(new Error('请先连接 MQTT Broker'));
    }
    return new Promise((resolve, reject) => {
      client.publish(topic, Buffer.from(payload), { qos, retain }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}
