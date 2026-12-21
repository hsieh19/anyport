<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { Plus, Copy, Trash2, MoreVertical, PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next';
import { useMqttDebuggerStore } from '@/stores/mqttDebuggerStore';

const store = useMqttDebuggerStore();
const collapsed = ref(false);
const openMenuId = ref<string | null>(null);

function toggleMenu(id: string) {
  openMenuId.value = openMenuId.value === id ? null : id;
}

function closeMenu() {
  openMenuId.value = null;
}

function handleDuplicate(id: string) {
  closeMenu();
  void store.duplicateConnection(id);
}

function handleDelete(id: string, name: string) {
  closeMenu();
  if (!confirm(`确定删除连接「${name}」吗？`)) return;
  void store.deleteConnection(id);
}

onMounted(() => {
  document.addEventListener('click', closeMenu);
});

onUnmounted(() => {
  document.removeEventListener('click', closeMenu);
});
</script>

<template>
  <aside class="mqtt-conn-sidebar" :class="{ collapsed }">
    <div class="mqtt-sidebar-head">
      <span v-if="!collapsed">连接</span>
      <div class="mqtt-sidebar-actions">
        <button
          v-if="!collapsed"
          class="mqtt-icon-btn"
          title="新建连接"
          @click="store.createConnection()"
        >
          <Plus :size="16" />
        </button>
        <button
          class="mqtt-icon-btn"
          :title="collapsed ? '展开连接列表' : '收起连接列表'"
          @click="collapsed = !collapsed"
        >
          <PanelLeftOpen v-if="collapsed" :size="16" />
          <PanelLeftClose v-else :size="16" />
        </button>
      </div>
    </div>

    <div v-if="!collapsed" class="mqtt-conn-list">
      <div
        v-for="conn in store.connections"
        :key="conn.id"
        class="mqtt-conn-card"
        :class="{ active: conn.id === store.activeConnectionId }"
        @click="store.selectConnection(conn.id)"
      >
        <span
          class="mqtt-proto-ribbon"
          :class="{ tcp: conn.protocol === 'mqtt' || conn.protocol === 'mqtts' }"
        >
          {{ conn.protocol }}
        </span>

        <div class="mqtt-conn-card-top">
          <span
            class="mqtt-status-dot"
            :class="store.statuses[conn.id] || 'disconnected'"
          ></span>
          <span class="mqtt-conn-name">{{ conn.name || '未命名连接' }}</span>
        </div>

        <div class="mqtt-conn-card-bottom">
          <div class="mqtt-conn-sub">
            {{ conn.username ? `${conn.username}@` : '' }}{{ conn.host }}:{{ conn.port }}
          </div>

          <div class="mqtt-conn-menu-wrap" @click.stop>
            <button
              class="mqtt-icon-btn"
              style="width: 22px; height: 22px"
              title="更多操作"
              @click="toggleMenu(conn.id)"
            >
              <MoreVertical :size="14" />
            </button>

            <div v-if="openMenuId === conn.id" class="mqtt-conn-dropdown">
              <button class="mqtt-dropdown-item" @click="handleDuplicate(conn.id)">
                <Copy :size="13" />
                <span>复制连接</span>
              </button>
              <button class="mqtt-dropdown-item danger" @click="handleDelete(conn.id, conn.name)">
                <Trash2 :size="13" />
                <span>删除连接</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="store.connections.length === 0" class="mqtt-empty-hint" style="padding: 24px 8px">
        点击右上角 + 新建连接
      </div>
    </div>
  </aside>
</template>
