<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  ChevronUp,
  ChevronDown,
  RefreshCw,
  Play,
  Square,
  KeyRound,
  Eye,
  EyeOff,
  Trash2,
} from 'lucide-vue-next';
import { useMqttDebuggerStore } from '@/stores/mqttDebuggerStore';
import { fetchCloudMqttConfig } from '@/services/cloudConfigService';
import type { MqttProtocol } from '@/types/mqttClient';

const emit = defineEmits<{
  toast: [msg: string, ok?: boolean];
}>();

const store = useMqttDebuggerStore();
const expanded = ref(true);

// 切换左侧连接时：未连接自动展开表单，已连接默认收起
watch(
  () => store.activeConnectionId,
  () => {
    expanded.value = store.activeStatus !== 'connected';
  }
);
const showPassword = ref(false);
const showCloudModal = ref(false);
const cloudCode = ref('');
const cloudLoading = ref(false);

const DEFAULT_PORTS: Record<MqttProtocol, number> = {
  ws: 8083,
  wss: 8084,
  mqtt: 1883,
  mqtts: 8883,
};

function onProtocolChange(nextProto: MqttProtocol) {
  const conn = store.activeConnection;
  if (!conn) return;
  const isDefaultPort = Object.values(DEFAULT_PORTS).includes(Number(conn.port));
  const nextPort = isDefaultPort ? DEFAULT_PORTS[nextProto] : conn.port;
  void store.updateActiveProfile({ protocol: nextProto, port: nextPort });
}

async function toggleConnect() {
  if (store.activeStatus === 'connected' || store.activeStatus === 'connecting') {
    await store.disconnectActive();
    emit('toast', '已断开连接');
    return;
  }
  try {
    await store.connectActive();
    expanded.value = false;
    emit('toast', 'MQTT 连接成功');
  } catch (err: any) {
    emit('toast', err?.message || '连接失败', false);
  }
}

async function applyCloudConfig() {
  if (!cloudCode.value.trim()) return;
  cloudLoading.value = true;
  try {
    const data = await fetchCloudMqttConfig(cloudCode.value);
    const patch: Record<string, any> = {};
    if (data.brokerUrl) {
      try {
        const u = new URL(data.brokerUrl);
        const proto = u.protocol.replace(':', '') as MqttProtocol;
        if (['ws', 'wss', 'mqtt', 'mqtts'].includes(proto)) {
          patch.protocol = proto;
        }
        patch.host = u.hostname;
        patch.port = Number(u.port) || DEFAULT_PORTS[patch.protocol as MqttProtocol] || 8084;
        patch.path = u.pathname || '/mqtt';
      } catch {
        patch.host = data.brokerUrl;
      }
    }
    if (data.username !== undefined) patch.username = data.username;
    if (data.password !== undefined) patch.password = data.password;
    await store.updateActiveProfile(patch);
    showCloudModal.value = false;
    cloudCode.value = '';
    emit('toast', '已从云端填充连接参数');
  } catch (err: any) {
    emit('toast', err?.message || '提取失败', false);
  } finally {
    cloudLoading.value = false;
  }
}

function statusText(status: string): string {
  switch (status) {
    case 'connected':
      return '已连接';
    case 'connecting':
      return '连接中...';
    case 'reconnecting':
      return '重连中...';
    case 'error':
      return '连接异常';
    default:
      return '未连接';
  }
}
</script>

<template>
  <section v-if="store.activeConnection" class="mqtt-form-section">
    <div class="mqtt-form-topbar">
      <div class="mqtt-form-title-wrap">
        <span class="mqtt-form-title">{{ store.activeConnection.name || '未命名连接' }}</span>
        <button
          class="mqtt-icon-btn"
          :title="expanded ? '收起配置' : '展开配置'"
          @click="expanded = !expanded"
        >
          <ChevronUp v-if="expanded" :size="16" />
          <ChevronDown v-else :size="16" />
        </button>
        <span class="mqtt-state-pill" :class="store.activeStatus">
          {{ statusText(store.activeStatus) }}
        </span>
      </div>

      <div class="mqtt-form-actions">
        <button
          class="mqtt-btn"
          title="使用提取密码填充云端 MQTT 参数"
          :disabled="store.activeStatus === 'connected'"
          @click="showCloudModal = true"
        >
          <KeyRound :size="14" />
          <span>云端提取</span>
        </button>
        <button
          class="mqtt-btn"
          title="清空当前连接消息记录"
          @click="store.clearActiveMessages()"
        >
          <Trash2 :size="14" />
          <span>清屏</span>
        </button>
        <button
          class="mqtt-btn"
          :class="store.activeStatus === 'connected' ? 'mqtt-btn-disconnect' : 'mqtt-btn-connect'"
          :disabled="store.activeStatus === 'connecting'"
          @click="toggleConnect"
        >
          <Square v-if="store.activeStatus === 'connected'" :size="13" />
          <Play v-else :size="13" />
          <span>
            {{
              store.activeStatus === 'connected'
                ? '断开'
                : store.activeStatus === 'connecting'
                  ? '连接中...'
                  : '连接'
            }}
          </span>
        </button>
      </div>
    </div>

    <div v-if="expanded" class="mqtt-form-grid">
      <div class="mqtt-field">
        <label>* 名称</label>
        <input
          class="mqtt-input"
          :value="store.activeConnection.name"
          @input="(e) => store.updateActiveProfile({ name: (e.target as HTMLInputElement).value })"
        />
      </div>

      <div class="mqtt-field">
        <label>Client ID</label>
        <div class="mqtt-input-group">
          <input
            class="mqtt-input"
            :disabled="store.activeStatus === 'connected'"
            :value="store.activeConnection.clientId"
            @input="(e) => store.updateActiveProfile({ clientId: (e.target as HTMLInputElement).value })"
          />
          <button
            class="mqtt-icon-btn"
            style="border-color: var(--color-border)"
            title="随机生成 Client ID"
            :disabled="store.activeStatus === 'connected'"
            @click="store.regenerateClientId()"
          >
            <RefreshCw :size="13" />
          </button>
        </div>
      </div>

      <div class="mqtt-field">
        <label>用户名</label>
        <input
          class="mqtt-input"
          :disabled="store.activeStatus === 'connected'"
          :value="store.activeConnection.username"
          placeholder="可选"
          @input="(e) => store.updateActiveProfile({ username: (e.target as HTMLInputElement).value })"
        />
      </div>

      <div class="mqtt-field">
        <label>
          <span>* 服务器地址</span>
          <span
            v-if="store.activeConnection.protocol === 'mqtt' || store.activeConnection.protocol === 'mqtts'"
            style="color: var(--color-primary); font-size: 0.68rem"
          >
            经本地 Bridge TCP 隧道
          </span>
        </label>
        <div class="mqtt-input-group">
          <select
            class="mqtt-select"
            style="width: 92px; flex-shrink: 0"
            :disabled="store.activeStatus === 'connected'"
            :value="store.activeConnection.protocol"
            @change="(e) => onProtocolChange((e.target as HTMLSelectElement).value as MqttProtocol)"
          >
            <option value="wss">wss://</option>
            <option value="ws">ws://</option>
            <option value="mqtt">mqtt://</option>
            <option value="mqtts">mqtts://</option>
          </select>
          <input
            class="mqtt-input"
            :disabled="store.activeStatus === 'connected'"
            :value="store.activeConnection.host"
            placeholder="broker.emqx.io"
            @input="(e) => store.updateActiveProfile({ host: (e.target as HTMLInputElement).value })"
          />
        </div>
      </div>

      <div class="mqtt-field">
        <label>
          <span>* 端口 & {{ ['mqtt', 'mqtts'].includes(store.activeConnection.protocol) ? '网桥端口' : 'Path' }}</span>
        </label>
        <div class="mqtt-input-group">
          <input
            class="mqtt-input"
            type="number"
            style="width: 90px; flex-shrink: 0"
            :disabled="store.activeStatus === 'connected'"
            :value="store.activeConnection.port"
            @input="(e) => store.updateActiveProfile({ port: Number((e.target as HTMLInputElement).value) || 8084 })"
          />
          <input
            v-if="['ws', 'wss'].includes(store.activeConnection.protocol)"
            class="mqtt-input"
            :disabled="store.activeStatus === 'connected'"
            :value="store.activeConnection.path"
            placeholder="/mqtt"
            @input="(e) => store.updateActiveProfile({ path: (e.target as HTMLInputElement).value })"
          />
          <input
            v-else
            class="mqtt-input"
            type="number"
            title="本地 anyport-bridge 端口（默认 8081）"
            :disabled="store.activeStatus === 'connected'"
            :value="store.activeConnection.bridgePort ?? 8081"
            placeholder="Bridge 8081"
            @input="(e) => store.updateActiveProfile({ bridgePort: Number((e.target as HTMLInputElement).value) || 8081 })"
          />
        </div>
      </div>

      <div class="mqtt-field">
        <label>
          <span>密码</span>
          <span
            v-if="store.activeConnection.password"
            style="cursor: pointer; color: var(--color-primary); font-size: 0.68rem"
            @click="store.clearSavedPassword()"
          >
            清除密码
          </span>
        </label>
        <div class="mqtt-input-group">
          <input
            class="mqtt-input"
            :type="showPassword ? 'text' : 'password'"
            :disabled="store.activeStatus === 'connected'"
            :value="store.activeConnection.password"
            placeholder="可选（保存在本地 IndexedDB）"
            @input="(e) => store.updateActiveProfile({ password: (e.target as HTMLInputElement).value })"
          />
          <button
            class="mqtt-icon-btn"
            style="border-color: var(--color-border)"
            @click="showPassword = !showPassword"
          >
            <EyeOff v-if="showPassword" :size="13" />
            <Eye v-else :size="13" />
          </button>
        </div>
      </div>

      <div class="mqtt-field">
        <label>Keep Alive (秒)</label>
        <input
          class="mqtt-input"
          type="number"
          min="5"
          :disabled="store.activeStatus === 'connected'"
          :value="store.activeConnection.keepalive"
          @input="(e) => store.updateActiveProfile({ keepalive: Number((e.target as HTMLInputElement).value) || 60 })"
        />
      </div>

      <div class="mqtt-field">
        <label>MQTT 版本</label>
        <select
          class="mqtt-select"
          :disabled="store.activeStatus === 'connected'"
          :value="store.activeConnection.protocolVersion"
          @change="(e) => store.updateActiveProfile({ protocolVersion: Number((e.target as HTMLSelectElement).value) as 4 | 5 })"
        >
          <option :value="4">MQTT 3.1.1</option>
          <option :value="5">MQTT 5.0</option>
        </select>
      </div>

      <div class="mqtt-field">
        <label title="勾选(true)时每次连接都建立全新会话，不恢复历史订阅和离线消息；取消(false)时使用相同 Client ID 重连可恢复上次会话">Clean Start</label>
        <label style="flex-direction: row; justify-content: flex-start; gap: 8px; height: 30px; cursor: pointer; font-size: 0.8rem; color: var(--color-text)">
          <input
            type="checkbox"
            :disabled="store.activeStatus === 'connected'"
            :checked="store.activeConnection.clean"
            @change="(e) => store.updateActiveProfile({ clean: (e.target as HTMLInputElement).checked })"
          />
          <span>{{ store.activeConnection.clean ? 'true (新建会话)' : 'false (持久会话)' }}</span>
        </label>
      </div>
    </div>

    <div v-if="store.activeError" class="mqtt-form-error">
      ⚠️ {{ store.activeError }}
    </div>

    <!-- 云端提取弹窗 -->
    <div v-if="showCloudModal" class="mqtt-modal-mask" @click.self="showCloudModal = false">
      <div class="mqtt-modal-card">
        <div class="mqtt-modal-title">
          <span>🔑 云端提取 MQTT 参数</span>
          <button class="mqtt-icon-btn" @click="showCloudModal = false">×</button>
        </div>
        <div class="mqtt-field">
          <label>提取密码</label>
          <input
            v-model="cloudCode"
            type="password"
            class="mqtt-input"
            placeholder="请输入提取密码"
            @keydown.enter="applyCloudConfig"
          />
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 8px">
          <button class="mqtt-btn" @click="showCloudModal = false">取消</button>
          <button class="mqtt-btn mqtt-btn-connect" :disabled="cloudLoading" @click="applyCloudConfig">
            {{ cloudLoading ? '提取中...' : '确定提取' }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
