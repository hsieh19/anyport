<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref } from 'vue';
import './styles/mqtt-ui.css';
import { useMqttDebuggerStore } from '@/stores/mqttDebuggerStore';
import MqttConnectionSidebar from './MqttConnectionSidebar.vue';
import MqttConnectionForm from './MqttConnectionForm.vue';
import MqttSubscriptionList from './MqttSubscriptionList.vue';
import MqttMessageList from './MqttMessageList.vue';
import MqttPublishBar from './MqttPublishBar.vue';

const store = useMqttDebuggerStore();
const publishBarRef = ref<InstanceType<typeof MqttPublishBar> | null>(null);

const toast = reactive({
  show: false,
  msg: '',
  ok: true,
  timer: 0 as number,
});

function showToast(msg: string, ok = true) {
  toast.msg = msg;
  toast.ok = ok;
  toast.show = true;
  if (toast.timer) window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => {
    toast.show = false;
    toast.timer = 0;
  }, 2800);
}

onMounted(() => {
  void store.loadConnections();
});

onUnmounted(() => {
  if (toast.timer) window.clearTimeout(toast.timer);
});
</script>

<template>
  <div class="mqtt-debugger-root">
    <!-- 左侧多连接列表 -->
    <MqttConnectionSidebar />

    <!-- 右侧调试工作区 -->
    <div v-if="store.activeConnection" class="mqtt-workspace">
      <MqttConnectionForm @toast="showToast" />

      <div class="mqtt-main-split">
        <MqttSubscriptionList @toast="showToast" />

        <div class="mqtt-chat-pane">
          <MqttMessageList
            @fill-topic="(t) => publishBarRef?.setTopic(t)"
            @toast="showToast"
          />
          <MqttPublishBar ref="publishBarRef" @toast="showToast" />
        </div>
      </div>
    </div>

    <div v-else class="mqtt-empty-hint" style="flex: 1">
      请从左侧新建或选择一个 MQTT 连接
    </div>

    <div
      v-if="toast.show"
      class="mqtt-toast"
      :style="{ background: toast.ok ? '#10b981' : '#ef4444' }"
    >
      {{ toast.msg }}
    </div>
  </div>
</template>
