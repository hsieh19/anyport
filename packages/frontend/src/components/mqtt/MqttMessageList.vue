<script setup lang="ts">
import { ref, watch, nextTick } from 'vue';
import { Copy, Search } from 'lucide-vue-next';
import { useMqttDebuggerStore } from '@/stores/mqttDebuggerStore';
import { decodeMqttPayload } from '@/services/mqttPayloadCodec';
import { formatDateTime } from '@/utils/id';
import type { MqttMessageItem, MqttPayloadFormat } from '@/types/mqttClient';

const emit = defineEmits<{
  fillTopic: [topic: string];
  toast: [msg: string, ok?: boolean];
}>();

const store = useMqttDebuggerStore();
const scrollBoxRef = ref<HTMLDivElement | null>(null);
const autoScroll = ref(true);

function handleScroll() {
  const el = scrollBoxRef.value;
  if (!el) return;
  autoScroll.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
}

watch(
  () => store.activeMessages.length,
  async () => {
    if (!autoScroll.value) return;
    await nextTick();
    if (scrollBoxRef.value) {
      scrollBoxRef.value.scrollTop = scrollBoxRef.value.scrollHeight;
    }
  }
);

function formatMsgTime(ts: number): string {
  const ms = String(ts % 1000).padStart(3, '0');
  return `${formatDateTime(ts)}.${ms}`;
}

function renderPayload(msg: MqttMessageItem): string {
  return decodeMqttPayload(msg.payload, store.payloadDisplayFormat).text;
}

async function copyPayload(msg: MqttMessageItem) {
  try {
    await navigator.clipboard.writeText(renderPayload(msg));
    emit('toast', '已复制 Payload');
  } catch {
    emit('toast', '复制失败', false);
  }
}
</script>

<template>
  <div style="flex: 1; display: flex; flex-direction: column; min-height: 0">
    <!-- 顶部格式与过滤工具栏 -->
    <div class="mqtt-msg-toolbar">
      <div class="mqtt-msg-toolbar-left">
        <select
          class="mqtt-select"
          style="width: 112px; height: 26px; font-size: 0.76rem"
          :value="store.payloadDisplayFormat"
          @change="(e) => (store.payloadDisplayFormat = (e.target as HTMLSelectElement).value as MqttPayloadFormat)"
        >
          <option value="plaintext">Plaintext</option>
          <option value="json">JSON</option>
          <option value="hex">Hex</option>
          <option value="base64">Base64</option>
        </select>

        <div class="mqtt-input-group" style="position: relative">
          <Search :size="13" style="position: absolute; left: 7px; color: var(--color-text-muted)" />
          <input
            v-model="store.searchKeyword"
            class="mqtt-input"
            style="height: 26px; width: 180px; padding-left: 24px; font-size: 0.76rem"
            placeholder="过滤 Topic / 内容..."
          />
        </div>
      </div>

      <div class="mqtt-msg-toolbar-right">
        <div class="mqtt-dir-tabs">
          <button
            class="mqtt-dir-tab"
            :class="{ active: store.directionFilter === 'all' }"
            @click="store.directionFilter = 'all'"
          >
            全部
          </button>
          <button
            class="mqtt-dir-tab"
            :class="{ active: store.directionFilter === 'rx' }"
            @click="store.directionFilter = 'rx'"
          >
            已接收
          </button>
          <button
            class="mqtt-dir-tab"
            :class="{ active: store.directionFilter === 'tx' }"
            @click="store.directionFilter = 'tx'"
          >
            已发送
          </button>
        </div>
      </div>
    </div>

    <!-- 气泡消息流 -->
    <div ref="scrollBoxRef" class="mqtt-msg-scroll" @scroll="handleScroll">
      <div
        v-for="msg in store.activeMessages"
        :key="msg.id"
        class="mqtt-msg-row"
        :class="msg.direction"
      >
        <div
          class="mqtt-msg-bubble"
          :style="{ '--msg-accent': store.getMessageAccentColor(msg) }"
        >
          <div class="mqtt-msg-head">
            <span
              class="mqtt-msg-topic"
              title="点击填入底部发布 Topic"
              @click="emit('fillTopic', msg.topic)"
            >
              Topic: {{ msg.topic }}
            </span>
            <div class="mqtt-msg-badges">
              <span>QoS: {{ msg.qos }}</span>
              <span v-if="msg.retain" style="color: var(--color-warning)">Retain</span>
              <button
                class="mqtt-icon-btn"
                style="width: 20px; height: 20px"
                title="复制 Payload"
                @click="copyPayload(msg)"
              >
                <Copy :size="11" />
              </button>
            </div>
          </div>

          <pre class="mqtt-msg-payload">{{ renderPayload(msg) }}</pre>
        </div>
        <div class="mqtt-msg-time">{{ formatMsgTime(msg.timestamp) }}</div>
      </div>

      <div v-if="store.activeMessages.length === 0" class="mqtt-empty-hint">
        暂无消息记录。连接 Broker 并订阅 Topic 或在下方发送消息即可开始调试。
      </div>
    </div>
  </div>
</template>
