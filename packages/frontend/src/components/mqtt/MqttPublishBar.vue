<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue';
import { Send, ChevronLeft, ChevronRight, Sparkles } from 'lucide-vue-next';
import { useMqttDebuggerStore } from '@/stores/mqttDebuggerStore';
import { formatJsonText } from '@/services/mqttPayloadCodec';
import type { MqttPayloadFormat, MqttQoS } from '@/types/mqttClient';

const emit = defineEmits<{
  toast: [msg: string, ok?: boolean];
}>();

const store = useMqttDebuggerStore();

const format = ref<MqttPayloadFormat>('json');
const qos = ref<MqttQoS>(0);
const retain = ref(false);
const clearAfterSend = ref(localStorage.getItem('anyport_mqtt_clear_after_send') === '1');
const topic = ref('testtopic/1');
const payloadText = ref('{\n  "msg": "hello"\n}');
const historyIndex = ref(-1);

watch(
  () => store.activeConnectionId,
  () => {
    historyIndex.value = -1;
  }
);

// 顶部拖拽调整输入区高度（向上拖增加高度）
const editorHeight = ref(90);
const isResizing = ref(false);
let dragStartY = 0;
let dragStartHeight = 90;

function onToggleClearAfterSend(val: boolean) {
  clearAfterSend.value = val;
  localStorage.setItem('anyport_mqtt_clear_after_send', val ? '1' : '0');
}

function startResize(e: MouseEvent) {
  isResizing.value = true;
  dragStartY = e.clientY;
  dragStartHeight = editorHeight.value;
  document.addEventListener('mousemove', onResizing);
  document.addEventListener('mouseup', stopResize);
  document.body.style.cursor = 'ns-resize';
  document.body.style.userSelect = 'none';
}

function onResizing(e: MouseEvent) {
  if (!isResizing.value) return;
  const deltaY = dragStartY - e.clientY; // 向上拖动 deltaY > 0，高度增加
  editorHeight.value = Math.min(420, Math.max(64, dragStartHeight + deltaY));
}

function stopResize() {
  if (!isResizing.value) return;
  isResizing.value = false;
  document.removeEventListener('mousemove', onResizing);
  document.removeEventListener('mouseup', stopResize);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
}

onUnmounted(() => {
  stopResize();
});

const topicSuggestions = computed(() => {
  const set = new Set<string>();
  store.activeConnection?.subscriptions.forEach((s) => set.add(s.topic));
  store.activePublishHistory.forEach((h) => set.add(h.topic));
  return Array.from(set);
});

function setTopic(nextTopic: string) {
  topic.value = nextTopic;
}

defineExpose({ setTopic });

function handleFormatJson() {
  try {
    payloadText.value = formatJsonText(payloadText.value);
    format.value = 'json';
  } catch {
    emit('toast', '当前内容不是有效的 JSON', false);
  }
}

function browseHistory(delta: number) {
  const hist = store.activePublishHistory;
  if (hist.length === 0) return;
  const next = historyIndex.value + delta;
  if (next < 0) {
    historyIndex.value = -1;
    return;
  }
  if (next >= hist.length) return;
  historyIndex.value = next;
  const item = hist[next]!;
  topic.value = item.topic;
  payloadText.value = item.payloadText;
  format.value = item.format;
  qos.value = item.qos;
  retain.value = item.retain;
}

async function handlePublish() {
  try {
    await store.publishMessage(topic.value, payloadText.value, format.value, qos.value, retain.value);
    historyIndex.value = -1;
    if (clearAfterSend.value) {
      payloadText.value = '';
    }
    emit('toast', '消息已发送');
  } catch (err: any) {
    emit('toast', err?.message || '发送失败', false);
  }
}
</script>

<template>
  <div class="mqtt-pub-bar">
    <!-- 顶部拖拽调高分隔条 -->
    <div
      class="mqtt-pub-resizer"
      :class="{ active: isResizing }"
      title="上下拖拽调整输入区高度"
      @mousedown.prevent="startResize"
    >
      <span class="mqtt-pub-resizer-pill"></span>
    </div>

    <div class="mqtt-pub-tools">
      <div class="mqtt-pub-tools-left">
        <select
          v-model="format"
          class="mqtt-select"
          style="width: 108px; height: 26px; font-size: 0.76rem"
        >
          <option value="json">JSON</option>
          <option value="plaintext">Plaintext</option>
          <option value="hex">Hex</option>
          <option value="base64">Base64</option>
        </select>

        <select
          v-model="qos"
          class="mqtt-select"
          style="width: 82px; height: 26px; font-size: 0.76rem"
        >
          <option :value="0">QoS 0</option>
          <option :value="1">QoS 1</option>
          <option :value="2">QoS 2</option>
        </select>

        <label
          title="保留消息：勾选后 Broker 会保存该 Topic 的最后一条消息，后续新订阅此 Topic 的客户端会立即收到它；发送空内容+勾选 Retain 可清除保留消息"
          style="display: flex; align-items: center; gap: 4px; font-size: 0.76rem; color: var(--color-text-secondary); cursor: pointer"
        >
          <input type="checkbox" v-model="retain" />
          <span>Retain</span>
        </label>

        <label
          title="勾选后每次发送成功自动清空输入框（仍可通过右侧历史翻页找回）"
          style="display: flex; align-items: center; gap: 4px; font-size: 0.76rem; color: var(--color-text-secondary); cursor: pointer"
        >
          <input
            type="checkbox"
            :checked="clearAfterSend"
            @change="(e) => onToggleClearAfterSend((e.target as HTMLInputElement).checked)"
          />
          <span>发送后清空</span>
        </label>

        <button
          v-if="format === 'json'"
          class="mqtt-btn"
          style="height: 26px; padding: 0 8px; font-size: 0.74rem"
          title="美化 JSON"
          @click="handleFormatJson"
        >
          <Sparkles :size="12" />
          <span>格式化</span>
        </button>
      </div>

      <div class="mqtt-pub-tools-right">
        <button
          class="mqtt-icon-btn"
          style="width: 24px; height: 24px"
          title="上一条发送历史"
          :disabled="store.activePublishHistory.length === 0"
          @click="browseHistory(1)"
        >
          <ChevronLeft :size="14" />
        </button>
        <span style="font-size: 0.72rem; color: var(--color-text-secondary); font-family: var(--font-mono)">
          {{ historyIndex >= 0 ? historyIndex + 1 : 0 }}/{{ store.activePublishHistory.length }}
        </span>
        <button
          class="mqtt-icon-btn"
          style="width: 24px; height: 24px"
          title="下一条发送历史"
          :disabled="historyIndex < 0"
          @click="browseHistory(-1)"
        >
          <ChevronRight :size="14" />
        </button>
      </div>
    </div>

    <div class="mqtt-pub-topic-row">
      <input
        v-model="topic"
        list="mqtt-topic-suggestions"
        class="mqtt-input"
        style="height: 28px; font-family: var(--font-mono)"
        placeholder="Topic，例如：testtopic/1"
      />
      <datalist id="mqtt-topic-suggestions">
        <option v-for="t in topicSuggestions" :key="t" :value="t" />
      </datalist>
    </div>

    <div class="mqtt-pub-editor-wrap">
      <textarea
        v-model="payloadText"
        class="mqtt-pub-textarea"
        :style="{ height: `${editorHeight}px` }"
        :placeholder="format === 'hex' ? '输入 HEX 字节，如: 01 03 00 00 00 02' : '输入 Payload 内容 (Ctrl + Enter 发送)'"
        @keydown.ctrl.enter.prevent="handlePublish"
      ></textarea>
      <button
        class="mqtt-send-fab"
        title="发送 (Ctrl + Enter)"
        :disabled="store.activeStatus !== 'connected'"
        @click="handlePublish"
      >
        <Send :size="15" />
      </button>
    </div>
  </div>
</template>
