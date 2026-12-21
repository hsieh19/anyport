<script setup lang="ts">
import { ref } from 'vue';
import { Plus, Trash2 } from 'lucide-vue-next';
import { useMqttDebuggerStore } from '@/stores/mqttDebuggerStore';
import type { MqttQoS } from '@/types/mqttClient';

const emit = defineEmits<{
  toast: [msg: string, ok?: boolean];
}>();

const store = useMqttDebuggerStore();

const showDialog = ref(false);
const topicInput = ref('');
const qosInput = ref<MqttQoS>(0);
const aliasInput = ref('');
const colorInput = ref(store.SUBSCRIPTION_COLORS[0]!);

function openAddDialog() {
  const idx = store.activeConnection?.subscriptions.length || 0;
  topicInput.value = '';
  qosInput.value = 0;
  aliasInput.value = '';
  colorInput.value = store.SUBSCRIPTION_COLORS[idx % store.SUBSCRIPTION_COLORS.length]!;
  showDialog.value = true;
}

async function submitSubscription() {
  try {
    await store.addSubscription(topicInput.value, qosInput.value, colorInput.value, aliasInput.value);
    showDialog.value = false;
    emit(
      'toast',
      store.activeStatus === 'connected' ? '订阅成功' : '已添加到订阅列表（连接后自动订阅）'
    );
  } catch (err: any) {
    emit('toast', err?.message || '订阅失败', false);
  }
}
</script>

<template>
  <aside v-if="store.activeConnection" class="mqtt-sub-pane">
    <div class="mqtt-sub-header">
      <button class="mqtt-btn mqtt-sub-add-btn" @click="openAddDialog">
        <Plus :size="14" />
        <span>添加订阅</span>
      </button>
    </div>

    <div class="mqtt-sub-list">
      <div
        v-for="sub in store.activeConnection.subscriptions"
        :key="sub.id"
        class="mqtt-sub-item"
        :class="{ filtered: store.activeSubscriptionFilterId === sub.id }"
        :style="{ '--sub-color': sub.color }"
        :title="`${sub.topic}（点击按此订阅过滤消息）`"
        @click="store.toggleSubscriptionFilter(sub.id)"
      >
        <div class="mqtt-sub-info">
          <div class="mqtt-sub-topic">{{ sub.alias || sub.topic }}</div>
          <div class="mqtt-sub-meta">
            <span>QoS {{ sub.qos }}</span>
            <span>· {{ sub.subscribed ? '已订阅' : '待连接' }}</span>
            <span v-if="store.getSubscriptionMessageCount(sub) > 0">
              · {{ store.getSubscriptionMessageCount(sub) }} 条
            </span>
          </div>
        </div>

        <button
          class="mqtt-icon-btn"
          style="width: 24px; height: 24px; flex-shrink: 0"
          title="取消订阅"
          @click.stop="store.removeSubscription(sub.id)"
        >
          <Trash2 :size="12" />
        </button>
      </div>

      <div
        v-if="store.activeConnection.subscriptions.length === 0"
        class="mqtt-empty-hint"
        style="padding: 24px 8px"
      >
        暂无订阅，点击上方按钮添加 Topic（支持 + / # 通配符）
      </div>
    </div>

    <!-- 添加订阅弹窗 -->
    <div v-if="showDialog" class="mqtt-modal-mask" @click.self="showDialog = false">
      <div class="mqtt-modal-card">
        <div class="mqtt-modal-title">
          <span>订阅 Topic</span>
          <button class="mqtt-icon-btn" @click="showDialog = false">×</button>
        </div>

        <div class="mqtt-field">
          <label>* Topic</label>
          <input
            v-model="topicInput"
            class="mqtt-input"
            placeholder="例如：v1/stores/+/nodes/#"
            @keydown.enter="submitSubscription"
          />
        </div>

        <div class="mqtt-field">
          <label>QoS</label>
          <select v-model="qosInput" class="mqtt-select">
            <option :value="0">0 - 最多一次</option>
            <option :value="1">1 - 至少一次</option>
            <option :value="2">2 - 仅一次</option>
          </select>
        </div>

        <div class="mqtt-field">
          <label>别名（可选）</label>
          <input v-model="aliasInput" class="mqtt-input" placeholder="如：设备心跳" />
        </div>

        <div class="mqtt-field">
          <label>标记颜色</label>
          <div class="mqtt-color-dots">
            <span
              v-for="c in store.SUBSCRIPTION_COLORS"
              :key="c"
              class="mqtt-color-dot"
              :class="{ selected: colorInput === c }"
              :style="{ background: c }"
              @click="colorInput = c"
            ></span>
          </div>
        </div>

        <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px">
          <button class="mqtt-btn" @click="showDialog = false">取消</button>
          <button class="mqtt-btn mqtt-btn-connect" @click="submitSubscription">确定</button>
        </div>
      </div>
    </div>
  </aside>
</template>
