import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { mqttDb } from '@/utils/db';
import { generateShortId, generateUUID } from '@/utils/id';
import { MqttClientManager } from '@/services/mqttClientManager';
import { encodeMqttPayload, mqttTopicMatches } from '@/services/mqttPayloadCodec';
import type {
  MqttConnectionProfile,
  MqttConnectionStatus,
  MqttMessageItem,
  MqttPayloadFormat,
  MqttPublishHistoryItem,
  MqttQoS,
  MqttSubscriptionItem,
} from '@/types/mqttClient';

const MAX_MESSAGES_PER_CONN = 500;
const MAX_PUBLISH_HISTORY = 20;
const sharedDecoder = new TextDecoder('utf-8', { fatal: false });

const SUBSCRIPTION_COLORS = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
  '#ef4444',
  '#14b8a6',
];

function createDefaultClientId(): string {
  return `anyport_${Math.random().toString(16).slice(2, 10)}`;
}

function createDefaultProfile(partial?: Partial<MqttConnectionProfile>): MqttConnectionProfile {
  const now = Date.now();
  return {
    id: generateUUID(),
    name: '新建 MQTT 连接',
    protocol: 'wss',
    host: 'broker.emqx.io',
    port: 8084,
    path: '/mqtt',
    clientId: createDefaultClientId(),
    username: '',
    password: '',
    keepalive: 60,
    clean: true,
    protocolVersion: 4,
    bridgePort: 8081,
    subscriptions: [],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export const useMqttDebuggerStore = defineStore('mqttDebugger', () => {
  const connections = ref<MqttConnectionProfile[]>([]);
  const activeConnectionId = ref<string | null>(null);
  const statuses = ref<Record<string, MqttConnectionStatus>>({});
  const errors = ref<Record<string, string>>({});
  const messagesByConn = ref<Record<string, MqttMessageItem[]>>({});
  const publishHistoryByConn = ref<Record<string, MqttPublishHistoryItem[]>>({});

  // 视图过滤状态
  const payloadDisplayFormat = ref<MqttPayloadFormat>('plaintext');
  const directionFilter = ref<'all' | 'rx' | 'tx'>('all');
  const searchKeyword = ref('');
  const activeSubscriptionFilterId = ref<string | null>(null);
  const isLoaded = ref(false);

  const persistTimers = new Map<string, number>();

  async function resubscribeAll(connId: string) {
    const conn = connections.value.find((c) => c.id === connId);
    if (!conn) return;
    for (const sub of conn.subscriptions) {
      if (sub.subscribed) continue;
      try {
        await manager.subscribe(conn.id, sub.topic, sub.qos);
        sub.subscribed = true;
      } catch {
        sub.subscribed = false;
      }
    }
  }

  const manager = new MqttClientManager({
    onStatusChange(connId, status, error) {
      statuses.value = { ...statuses.value, [connId]: status };
      if (error) {
        errors.value = { ...errors.value, [connId]: error };
      } else if (status === 'connected' || status === 'connecting') {
        const nextErr = { ...errors.value };
        delete nextErr[connId];
        errors.value = nextErr;
      }

      if (status === 'connected') {
        // 首次连接或网络闪断自动重连后，统一恢复所有订阅
        void resubscribeAll(connId);
      } else if (status === 'disconnected' || status === 'error') {
        const conn = connections.value.find((c) => c.id === connId);
        if (conn) {
          conn.subscriptions.forEach((s) => {
            s.subscribed = false;
          });
        }
      }
    },
    onMessage(connId, topic, payload, qos, retain) {
      appendMessage(connId, {
        id: generateShortId('msg'),
        connectionId: connId,
        direction: 'rx',
        topic,
        payload,
        qos,
        retain,
        timestamp: Date.now(),
      });
    },
  });

  function appendMessage(connId: string, item: MqttMessageItem) {
    const current = messagesByConn.value[connId] || [];
    const next = [...current, item];
    if (next.length > MAX_MESSAGES_PER_CONN) {
      next.shift();
    }
    messagesByConn.value = { ...messagesByConn.value, [connId]: next };
  }

  const activeConnection = computed<MqttConnectionProfile | null>(() => {
    return connections.value.find((c) => c.id === activeConnectionId.value) ?? null;
  });

  const activeStatus = computed<MqttConnectionStatus>(() => {
    if (!activeConnectionId.value) return 'disconnected';
    return statuses.value[activeConnectionId.value] || 'disconnected';
  });

  const activeError = computed<string>(() => {
    if (!activeConnectionId.value) return '';
    return errors.value[activeConnectionId.value] || '';
  });

  const activeMessages = computed<MqttMessageItem[]>(() => {
    const conn = activeConnection.value;
    if (!conn) return [];
    const list = messagesByConn.value[conn.id] || [];
    const dir = directionFilter.value;
    const kw = searchKeyword.value.trim().toLowerCase();
    const subFilter = activeSubscriptionFilterId.value
      ? conn.subscriptions.find((s) => s.id === activeSubscriptionFilterId.value)
      : null;

    return list.filter((msg) => {
      if (dir !== 'all' && msg.direction !== dir) return false;
      if (subFilter && !mqttTopicMatches(subFilter.topic, msg.topic)) return false;
      if (kw) {
        const topicMatch = msg.topic.toLowerCase().includes(kw);
        const text = sharedDecoder.decode(msg.payload).toLowerCase();
        if (!topicMatch && !text.includes(kw)) return false;
      }
      return true;
    });
  });

  const activePublishHistory = computed<MqttPublishHistoryItem[]>(() => {
    if (!activeConnectionId.value) return [];
    return publishHistoryByConn.value[activeConnectionId.value] || [];
  });

  async function loadConnections() {
    if (isLoaded.value) return;
    const saved = await mqttDb.getAll();
    if (saved.length > 0) {
      connections.value = saved
        .slice()
        .reverse()
        .map((c: any) => ({
          ...c,
          subscriptions: Array.isArray(c.subscriptions)
            ? c.subscriptions.map((s: any) => ({ ...s, subscribed: false }))
            : [],
        }));
      activeConnectionId.value = connections.value[0]!.id;
    } else {
      const starter = createDefaultProfile({ name: 'EMQX 公共测试' });
      connections.value = [starter];
      activeConnectionId.value = starter.id;
      await persistProfile(starter);
    }
    isLoaded.value = true;
  }

  async function persistProfile(profile: MqttConnectionProfile) {
    const existingTimer = persistTimers.get(profile.id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      persistTimers.delete(profile.id);
    }
    const plain: MqttConnectionProfile = JSON.parse(JSON.stringify(profile));
    plain.updatedAt = Date.now();
    await mqttDb.save(plain);
  }

  function schedulePersist(profile: MqttConnectionProfile) {
    const existingTimer = persistTimers.get(profile.id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    const timer = window.setTimeout(() => {
      persistTimers.delete(profile.id);
      void persistProfile(profile);
    }, 300);
    persistTimers.set(profile.id, timer);
  }

  async function createConnection() {
    const created = createDefaultProfile({
      name: `连接 ${connections.value.length + 1}`,
    });
    connections.value.unshift(created);
    activeConnectionId.value = created.id;
    activeSubscriptionFilterId.value = null;
    await persistProfile(created);
    return created;
  }

  async function duplicateConnection(id: string) {
    const src = connections.value.find((c) => c.id === id);
    if (!src) return;
    const copy = createDefaultProfile({
      ...JSON.parse(JSON.stringify(src)),
      id: generateUUID(),
      name: `${src.name} (副本)`,
      clientId: createDefaultClientId(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    copy.subscriptions.forEach((s) => {
      s.subscribed = false;
    });
    connections.value.unshift(copy);
    activeConnectionId.value = copy.id;
    await persistProfile(copy);
  }

  async function deleteConnection(id: string) {
    const pendingTimer = persistTimers.get(id);
    if (pendingTimer !== undefined) {
      window.clearTimeout(pendingTimer);
      persistTimers.delete(id);
    }
    await manager.disconnect(id);
    await mqttDb.delete(id);
    connections.value = connections.value.filter((c) => c.id !== id);

    const nextMsgs = { ...messagesByConn.value };
    delete nextMsgs[id];
    messagesByConn.value = nextMsgs;

    const nextHist = { ...publishHistoryByConn.value };
    delete nextHist[id];
    publishHistoryByConn.value = nextHist;

    const nextStatuses = { ...statuses.value };
    delete nextStatuses[id];
    statuses.value = nextStatuses;

    const nextErrors = { ...errors.value };
    delete nextErrors[id];
    errors.value = nextErrors;

    if (activeConnectionId.value === id) {
      activeConnectionId.value = connections.value[0]?.id ?? null;
      activeSubscriptionFilterId.value = null;
    }
  }

  function selectConnection(id: string) {
    activeConnectionId.value = id;
    activeSubscriptionFilterId.value = null;
  }

  function updateActiveProfile(patch: Partial<MqttConnectionProfile>) {
    const conn = activeConnection.value;
    if (!conn) return;
    Object.assign(conn, patch, { updatedAt: Date.now() });
    schedulePersist(conn);
  }

  function regenerateClientId() {
    const conn = activeConnection.value;
    if (!conn) return;
    conn.clientId = createDefaultClientId();
    schedulePersist(conn);
  }

  async function clearSavedPassword() {
    const conn = activeConnection.value;
    if (!conn) return;
    conn.password = '';
    await persistProfile(conn);
  }

  async function connectActive() {
    const conn = activeConnection.value;
    if (!conn) return;
    await persistProfile(conn);
    await manager.connect(conn);
    await resubscribeAll(conn.id);
  }

  async function disconnectActive() {
    if (!activeConnectionId.value) return;
    await manager.disconnect(activeConnectionId.value);
  }

  async function addSubscription(topic: string, qos: MqttQoS = 0, color?: string, alias?: string) {
    const conn = activeConnection.value;
    if (!conn) return;
    const cleanTopic = topic.trim();
    if (!cleanTopic) throw new Error('请输入订阅 Topic');

    const existing = conn.subscriptions.find((s) => s.topic === cleanTopic);
    if (existing) {
      existing.qos = qos;
      if (color) existing.color = color;
      if (alias !== undefined) existing.alias = alias;
      if (activeStatus.value === 'connected') {
        await manager.subscribe(conn.id, cleanTopic, qos);
        existing.subscribed = true;
      }
      await persistProfile(conn);
      return;
    }

    const nextColor =
      color || SUBSCRIPTION_COLORS[conn.subscriptions.length % SUBSCRIPTION_COLORS.length]!;
    const item: MqttSubscriptionItem = {
      id: generateShortId('sub'),
      topic: cleanTopic,
      qos,
      color: nextColor,
      alias: alias?.trim() || undefined,
      subscribed: false,
    };

    if (activeStatus.value === 'connected') {
      await manager.subscribe(conn.id, cleanTopic, qos);
      item.subscribed = true;
    }

    conn.subscriptions.push(item);
    await persistProfile(conn);
  }

  async function removeSubscription(subId: string) {
    const conn = activeConnection.value;
    if (!conn) return;
    const idx = conn.subscriptions.findIndex((s) => s.id === subId);
    if (idx === -1) return;
    const sub = conn.subscriptions[idx]!;
    if (activeStatus.value === 'connected' && sub.subscribed) {
      await manager.unsubscribe(conn.id, sub.topic).catch(() => {});
    }
    conn.subscriptions.splice(idx, 1);
    if (activeSubscriptionFilterId.value === subId) {
      activeSubscriptionFilterId.value = null;
    }
    await persistProfile(conn);
  }

  function toggleSubscriptionFilter(subId: string) {
    activeSubscriptionFilterId.value =
      activeSubscriptionFilterId.value === subId ? null : subId;
  }

  async function publishMessage(
    topic: string,
    payloadText: string,
    format: MqttPayloadFormat,
    qos: MqttQoS,
    retain: boolean
  ) {
    const conn = activeConnection.value;
    if (!conn) throw new Error('请先选择或创建连接');
    const cleanTopic = topic.trim();
    if (!cleanTopic) throw new Error('请输入发布 Topic');

    const bytes = encodeMqttPayload(payloadText, format);
    await manager.publish(conn.id, cleanTopic, bytes, qos, retain);

    appendMessage(conn.id, {
      id: generateShortId('tx'),
      connectionId: conn.id,
      direction: 'tx',
      topic: cleanTopic,
      payload: bytes,
      qos,
      retain,
      timestamp: Date.now(),
    });

    const hist = publishHistoryByConn.value[conn.id] || [];
    const nextHist: MqttPublishHistoryItem[] = [
      { topic: cleanTopic, payloadText, format, qos, retain, timestamp: Date.now() },
      ...hist.filter((h) => !(h.topic === cleanTopic && h.payloadText === payloadText && h.format === format)),
    ].slice(0, MAX_PUBLISH_HISTORY);
    publishHistoryByConn.value = { ...publishHistoryByConn.value, [conn.id]: nextHist };
  }

  function clearActiveMessages() {
    if (!activeConnectionId.value) return;
    messagesByConn.value = { ...messagesByConn.value, [activeConnectionId.value]: [] };
  }

  function getMessageAccentColor(msg: MqttMessageItem): string {
    if (msg.direction === 'tx') return 'var(--color-primary)';
    const conn = activeConnection.value;
    if (!conn) return '#10b981';
    const matched = conn.subscriptions.find((s) => mqttTopicMatches(s.topic, msg.topic));
    return matched?.color || '#10b981';
  }

  function getSubscriptionMessageCount(sub: MqttSubscriptionItem): number {
    const conn = activeConnection.value;
    if (!conn) return 0;
    const list = messagesByConn.value[conn.id] || [];
    return list.filter((m) => m.direction === 'rx' && mqttTopicMatches(sub.topic, m.topic)).length;
  }

  return {
    connections,
    activeConnectionId,
    statuses,
    errors,
    activeConnection,
    activeStatus,
    activeError,
    activeMessages,
    activePublishHistory,
    payloadDisplayFormat,
    directionFilter,
    searchKeyword,
    activeSubscriptionFilterId,
    SUBSCRIPTION_COLORS,
    loadConnections,
    createConnection,
    duplicateConnection,
    deleteConnection,
    selectConnection,
    updateActiveProfile,
    regenerateClientId,
    clearSavedPassword,
    connectActive,
    disconnectActive,
    addSubscription,
    removeSubscription,
    toggleSubscriptionFilter,
    publishMessage,
    clearActiveMessages,
    getMessageAccentColor,
    getSubscriptionMessageCount,
  };
});
