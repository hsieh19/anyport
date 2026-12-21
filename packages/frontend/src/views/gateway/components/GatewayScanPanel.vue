<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { GatewayConsoleContext } from '../composables/useGatewayConsole';

const props = defineProps<{
  ctx: GatewayConsoleContext;
}>();

const filterText = ref('');
const resultTab = ref<'registers' | 'slaves'>('registers');

watch(
  () => props.ctx.scanForm.scanType,
  (t) => {
    resultTab.value = t === 0 ? 'slaves' : 'registers';
  },
  { immediate: true }
);

const stateMeta = computed(() => {
  switch (props.ctx.scanStatus.state) {
    case 'running':
      return { text: '扫描中', color: '#0284c7', bg: '#e0f2fe' };
    case 'completed':
      return { text: '已完成', color: '#059669', bg: '#d1fae5' };
    case 'stopped':
      return { text: '已停止', color: '#d97706', bg: '#fef3c7' };
    case 'error':
      return { text: '异常终止', color: '#dc2626', bg: '#fee2e2' };
    default:
      return { text: '就绪空闲', color: '#64748b', bg: '#f1f5f9' };
  }
});

const isRunning = computed(() => props.ctx.scanStatus.state === 'running');
const isMode7Active = computed(() => props.ctx.sysStatus.mode === 7);

const filteredRegisters = computed(() => {
  const q = filterText.value.trim().toLowerCase();
  if (!q) return props.ctx.scanRegisters.value;
  return props.ctx.scanRegisters.value.filter((r) => {
    const dec = String(r.addr);
    const hex = '0x' + r.addr.toString(16).toLowerCase().padStart(4, '0');
    const val = String(r.val);
    return dec.includes(q) || hex.includes(q) || val.includes(q);
  });
});

function formatFc(fc: number): string {
  return `FC0${fc}`;
}

function formatHex16(v: number): string {
  return '0x' + (v & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

function exportCsv() {
  const rows = [['Address(Dec)', 'Address(Hex)', 'FuncCode', 'Value(Dec)', 'Value(Hex)']];
  for (const r of props.ctx.scanRegisters.value) {
    rows.push([
      String(r.addr),
      formatHex16(r.addr),
      formatFc(r.fc),
      String(r.val),
      formatHex16(r.val),
    ]);
  }
  const csv = rows.map((row) => row.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `modbus_scan_id${props.ctx.scanForm.slaveId}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div v-show="ctx.form.workMode === 7" class="gw-card">
    <div class="gw-card-title">
      <span>🔍 Modbus 寄存器与从站非侵入扫描</span>
      <span
        style="font-size: 12px; font-weight: 600; padding: 2px 10px; border-radius: 12px"
        :style="{ color: stateMeta.color, background: stateMeta.bg }"
      >
        {{ stateMeta.text }}
      </span>
    </div>

    <div
      v-if="!isMode7Active"
      class="notice-box"
      style="background: #fffbeb; border: 1px solid #f59e0b; color: #92400e; margin-bottom: 12px"
    >
      ⚠️ 当前设备运行模式为 <b>Mode {{ ctx.sysStatus.mode }}</b>。请先点击页面底部的「保存全量配置并重启网关」切换至 Mode 7，再启动扫描。
    </div>

    <!-- 顶部控制与进度栏 -->
    <div class="scan-topbar">
      <div class="scan-actions">
        <button
          class="btn-sm"
          style="background: #10b981; padding: 7px 16px; font-size: 13px"
          :disabled="!isMode7Active || isRunning || ctx.scanBusy.value"
          @click="ctx.startScan"
        >
          ▶ 启动扫描
        </button>
        <button
          class="btn-sm btn-danger"
          style="padding: 7px 16px; font-size: 13px"
          :disabled="!isRunning || ctx.scanBusy.value"
          @click="ctx.stopScan"
        >
          ⏹ 停止扫描
        </button>
        <button
          class="btn-sm btn-secondary"
          style="padding: 7px 12px; font-size: 13px"
          :disabled="!isMode7Active"
          @click="
            ctx.fetchScanStatus();
            ctx.fetchScanResult();
          "
        >
          🔄 刷新
        </button>
        <span v-if="ctx.scanStatus.errorMessage" style="color: #ef4444; font-size: 12px">
          错误: {{ ctx.scanStatus.errorMessage }}
        </span>
      </div>

      <div class="scan-progress-box">
        <div class="scan-progress-meta">
          <span>
            进度: <b>{{ ctx.scanStatus.percent }}%</b>
            ({{ ctx.scanStatus.doneSteps }} / {{ ctx.scanStatus.totalSteps }})
            <template v-if="isRunning">
              · 当前: <b>{{ ctx.scanStatus.currentTarget }}</b>
            </template>
          </span>
          <span>
            耗时: <b>{{ (ctx.scanStatus.elapsedMs / 1000).toFixed(1) }}s</b> · 超时:
            <b>{{ ctx.scanStatus.timeoutCount }}</b> · 异常:
            <b>{{ ctx.scanStatus.errorCount }}</b>
          </span>
        </div>
        <div class="scan-progress-track">
          <div
            class="scan-progress-bar"
            :style="{ width: `${Math.min(100, ctx.scanStatus.percent)}%` }"
          ></div>
        </div>
        <div v-if="ctx.scanStatus.truncated" style="color: #d97706; font-size: 11px; margin-top: 4px">
          ⚠️ 已达单次缓存上限（从站 64 / 寄存器 512），已安全截断保留。
        </div>
      </div>
    </div>

    <!-- 左右等高分栏主体 -->
    <div class="scan-split">
      <!-- 左侧：参数设置区 -->
      <div class="scan-left">
        <div class="grid-2">
          <div class="form-item">
            <label>传输协议</label>
            <select v-model.number="ctx.scanForm.protocol" :disabled="isRunning">
              <option :value="0">Modbus RTU (当前 RS485)</option>
              <option :value="1">Modbus TCP (网口)</option>
            </select>
          </div>
          <div class="form-item">
            <label>扫描维度</label>
            <select v-model.number="ctx.scanForm.scanType" :disabled="isRunning">
              <option :value="0">从站 ID 扫描 (在线设备)</option>
              <option :value="1">寄存器扫描 (只读寄存器)</option>
            </select>
          </div>
        </div>

        <!-- Modbus TCP 目标参数 -->
        <div v-if="ctx.scanForm.protocol === 1" class="grid-2">
          <div class="form-item">
            <label>目标 Modbus TCP IP</label>
            <input
              v-model="ctx.scanForm.targetIp"
              placeholder="例如 192.168.1.100"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item">
            <label>目标端口</label>
            <input
              v-model.number="ctx.scanForm.targetPort"
              type="number"
              min="1"
              max="65535"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item" style="grid-column: span 2">
            <label>网络链路选择</label>
            <select v-model.number="ctx.scanForm.netInterface" :disabled="isRunning">
              <option :value="0">自动 (优先 W5500，其次 WiFi)</option>
              <option :value="1">仅以太网 (W5500)</option>
              <option :value="2">仅 WiFi</option>
            </select>
          </div>
        </div>

        <!-- 从站 ID 扫描参数 -->
        <div v-if="ctx.scanForm.scanType === 0" class="grid-2">
          <div class="form-item">
            <label>起始从站 ID (1~247)</label>
            <input
              v-model.number="ctx.scanForm.startSlaveId"
              type="number"
              min="1"
              max="247"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item">
            <label>结束从站 ID (1~247)</label>
            <input
              v-model.number="ctx.scanForm.endSlaveId"
              type="number"
              min="1"
              max="247"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item">
            <label class="muted-label">探测功能码 (默认 FC03)</label>
            <select v-model.number="ctx.scanForm.probeFuncCode" disabled>
              <option :value="3">03 - 读保持寄存器 (FC03)</option>
              <option :value="4">04 - 读输入寄存器 (FC04)</option>
              <option :value="1">01 - 读线圈 (FC01)</option>
              <option :value="2">02 - 读离散输入 (FC02)</option>
            </select>
          </div>
          <div class="form-item">
            <label class="muted-label">探测地址 (默认 0)</label>
            <input
              v-model.number="ctx.scanForm.probeAddr"
              type="number"
              min="0"
              max="65535"
              disabled
            />
          </div>
        </div>

        <!-- 寄存器扫描参数 -->
        <div v-else class="grid-2">
          <div class="form-item">
            <label>目标从站 ID (1~247)</label>
            <input
              v-model.number="ctx.scanForm.slaveId"
              type="number"
              min="1"
              max="247"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item">
            <label>只读功能码</label>
            <select v-model.number="ctx.scanForm.funcCode" :disabled="isRunning">
              <option :value="3">03 - 读保持寄存器 (FC03)</option>
              <option :value="4">04 - 读输入寄存器 (FC04)</option>
              <option :value="1">01 - 读线圈 (FC01)</option>
              <option :value="2">02 - 读离散输入 (FC02)</option>
            </select>
          </div>
          <div class="form-item">
            <label>起始地址 (Base 0, 0~65535)</label>
            <input
              v-model.number="ctx.scanForm.startAddr"
              type="number"
              min="0"
              max="65535"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item">
            <label>结束地址 (Base 0, 0~65535)</label>
            <input
              v-model.number="ctx.scanForm.endAddr"
              type="number"
              min="0"
              max="65535"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item">
            <label>单次批量读取数 (1~125)</label>
            <input
              v-model.number="ctx.scanForm.batchSize"
              type="number"
              min="1"
              max="125"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item" style="display: flex; align-items: center; gap: 6px; padding-top: 18px">
            <input
              id="scan-adaptive-split"
              v-model="ctx.scanForm.adaptiveSplit"
              type="checkbox"
              style="width: auto"
              :disabled="isRunning"
            />
            <label for="scan-adaptive-split" style="margin: 0; cursor: pointer; font-size: 12px">
              异常自动二分探测
            </label>
          </div>
        </div>

        <!-- 通用时序 -->
        <div class="grid-2">
          <div class="form-item">
            <label>单次超时 (ms, 50~3000)</label>
            <input
              v-model.number="ctx.scanForm.timeoutMs"
              type="number"
              min="50"
              max="3000"
              :disabled="isRunning"
            />
          </div>
          <div class="form-item">
            <label>帧间间隔 (ms, 0~1000)</label>
            <input
              v-model.number="ctx.scanForm.intervalMs"
              type="number"
              min="0"
              max="1000"
              :disabled="isRunning"
            />
          </div>
        </div>
      </div>

      <!-- 右侧：扫描结果框（高度严格与左侧一致，内部滚动） -->
      <div class="scan-right">
        <div class="scan-right-head">
          <div class="scan-result-tabs">
            <button
              class="scan-tab-btn"
              :class="{ active: resultTab === 'registers' }"
              @click="resultTab = 'registers'"
            >
              📋 寄存器结果 ({{ ctx.scanRegisters.value.length }})
            </button>
            <button
              class="scan-tab-btn"
              :class="{ active: resultTab === 'slaves' }"
              @click="resultTab = 'slaves'"
            >
              📡 在线从站 ({{ ctx.scanSlaves.value.length }})
            </button>
          </div>
          <div v-if="resultTab === 'registers'" class="scan-right-tools">
            <input
              v-model="filterText"
              placeholder="过滤地址/数值..."
              class="scan-filter-input"
            />
            <button
              class="btn-sm btn-secondary"
              :disabled="ctx.scanRegisters.value.length === 0"
              @click="exportCsv"
            >
              ⬇ 导出 CSV
            </button>
          </div>
        </div>

        <!-- 寄存器结果滚动区 -->
        <div v-if="resultTab === 'registers'" class="scan-table-wrap">
          <div v-if="ctx.scanRegisters.value.length === 0" class="scan-empty">
            暂无寄存器扫描结果，请在左侧配置参数后点击「启动扫描」
          </div>
          <table v-else class="scan-table scan-table-mono">
            <thead>
              <tr>
                <th>地址 (Dec · Base 0)</th>
                <th>地址 (Hex)</th>
                <th>功能码</th>
                <th style="text-align: right">数值 (Dec / Uint16)</th>
                <th style="text-align: right">数值 (Hex)</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in filteredRegisters" :key="`${r.fc}-${r.addr}`">
                <td style="font-weight: 600">{{ r.addr }}</td>
                <td style="color: #64748b">{{ formatHex16(r.addr) }}</td>
                <td>{{ formatFc(r.fc) }}</td>
                <td style="text-align: right; color: #0284c7; font-weight: 600">
                  {{ r.val }}
                </td>
                <td style="text-align: right; color: #475569">
                  {{ formatHex16(r.val) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 在线从站结果滚动区 -->
        <div v-else class="scan-table-wrap">
          <div v-if="ctx.scanSlaves.value.length === 0" class="scan-empty">
            暂无在线从站记录，请在左侧选择「从站 ID 扫描」并点击「启动扫描」
          </div>
          <table v-else class="scan-table">
            <thead>
              <tr>
                <th>从站 ID</th>
                <th>应答耗时 (RTT)</th>
                <th>响应状态</th>
                <th style="text-align: right">快捷操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in ctx.scanSlaves.value" :key="s.id">
                <td style="font-weight: 600">ID {{ s.id }}</td>
                <td>{{ s.rtt }} ms</td>
                <td>
                  <span v-if="s.exc === 0" style="color: #10b981">正常响应</span>
                  <span v-else style="color: #f59e0b">在线 (Modbus 异常码 0x0{{ s.exc }})</span>
                </td>
                <td style="text-align: right">
                  <button class="btn-sm" style="padding: 2px 8px" @click="ctx.selectScannedSlave(s.id)">
                    扫描此从站寄存器
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.scan-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  background: var(--color-bg, #f8fafc);
  border: 1px solid var(--color-border, #e2e8f0);
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 14px;
}

.scan-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-shrink: 0;
}

.scan-progress-box {
  flex: 1;
  min-width: 260px;
}

.scan-progress-meta {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: #475569;
  margin-bottom: 6px;
}

.scan-progress-track {
  height: 7px;
  background: #e2e8f0;
  border-radius: 4px;
  overflow: hidden;
}

.scan-progress-bar {
  height: 100%;
  background: #0284c7;
  transition: width 0.25s ease;
}

.scan-split {
  display: grid;
  grid-template-columns: 480px 1fr;
  gap: 16px;
  align-items: stretch;
}

.scan-left {
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--color-bg, #f8fafc);
  border: 1px solid var(--color-border, #e2e8f0);
  border-radius: 8px;
  padding: 14px;
}

.scan-right {
  display: flex;
  flex-direction: column;
  height: 0;
  min-height: 100%;
  border: 1px solid var(--color-border, #e2e8f0);
  border-radius: 8px;
  background: var(--color-surface, #ffffff);
  overflow: hidden;
}

.scan-right-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  background: #f8fafc;
  border-bottom: 1px solid var(--color-border, #e2e8f0);
}

.scan-result-tabs {
  display: flex;
  gap: 6px;
}

.scan-tab-btn {
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 600;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: #64748b;
  cursor: pointer;
}

.scan-tab-btn.active {
  background: #ffffff;
  color: #0284c7;
  border-color: #cbd5e1;
}

.scan-right-tools {
  display: flex;
  gap: 6px;
  align-items: center;
}

.scan-filter-input {
  padding: 4px 8px;
  font-size: 12px;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
  width: 160px;
}

.scan-table-wrap {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
}

.scan-empty {
  height: 100%;
  min-height: 160px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: #94a3b8;
  padding: 16px;
  text-align: center;
}

.scan-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.scan-table-mono {
  font-family: monospace;
}

.scan-table thead th {
  position: sticky;
  top: 0;
  background: #f1f5f9;
  padding: 7px 10px;
  text-align: left;
  font-family: system-ui, sans-serif;
  font-weight: 600;
  color: #334155;
  border-bottom: 1px solid #e2e8f0;
  z-index: 1;
}

.scan-table tbody td {
  padding: 6px 10px;
  border-bottom: 1px solid #f1f5f9;
}

.scan-table tbody tr:hover {
  background: #f8fafc;
}

@media (max-width: 1024px) {
  .scan-split {
    grid-template-columns: 1fr;
  }

  .scan-right {
    height: 420px;
    min-height: 420px;
  }
}
</style>
