import { reactive, ref, computed } from 'vue';
import type { GatewayApiClient } from '../services/gatewayApi';
import type { MonitorLogItem } from '../types';

export function useGatewayMonitor(deps: {
  api: GatewayApiClient;
  showToast: (msg: string, ok?: boolean) => void;
}) {
  const { api, showToast } = deps;

  const monitorStats = reactive({
    totalFrames: 0,
    reqCount: 0,
    respCount: 0,
    timeoutCount: 0,
    crcErrorCount: 0,
    exceptionCount: 0,
    lastRttMs: 0,
    minRttMs: 0,
    maxRttMs: 0,
    avgRttMs: 0,
  });

  const monitorFilter = reactive({
    filterSlaveId: 0,
    filterFuncCode: 0,
    timeoutMs: 1000,
  });

  const monitorLogs = ref<MonitorLogItem[]>([]);
  const monitorAutoRefresh = ref(true);
  const monitorBoxRef = ref<HTMLDivElement | null>(null);

  const qualitySuccessRate = computed(() => {
    const closed = (monitorStats.respCount || 0) + (monitorStats.timeoutCount || 0);
    if (closed <= 0) return { text: '--', color: '#10b981' };
    const rate = (monitorStats.respCount / closed) * 100;
    const color = rate >= 98 ? '#10b981' : rate >= 90 ? '#f59e0b' : '#ef4444';
    return { text: `${rate.toFixed(1)}%`, color };
  });

  async function fetchMonitor(syncConfig = false) {
    try {
      const d = await api.apiGet('/api/monitor');
      const logs = Array.isArray(d) ? d : d.logs || [];
      if (d.stats) {
        Object.assign(monitorStats, d.stats);
      }
      if (syncConfig && d.config) {
        monitorFilter.filterSlaveId = d.config.filterSlaveId ?? 0;
        monitorFilter.filterFuncCode = d.config.filterFuncCode ?? 0;
        monitorFilter.timeoutMs = d.config.timeoutMs ?? 1000;
      }
      const box = monitorBoxRef.value;
      const atBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 30 : true;
      monitorLogs.value = logs;
      if (atBottom && box && logs.length) {
        setTimeout(() => {
          if (monitorBoxRef.value) {
            monitorBoxRef.value.scrollTop = monitorBoxRef.value.scrollHeight;
          }
        }, 20);
      }
    } catch {
      // 轮询期间静默忽略偶发抖动
    }
  }

  async function applyMonitorFilter() {
    try {
      await api.apiPost('/api/monitor/config', {
        filterSlaveId: Number(monitorFilter.filterSlaveId) || 0,
        filterFuncCode: Number(monitorFilter.filterFuncCode) || 0,
        timeoutMs: Number(monitorFilter.timeoutMs) || 1000,
      });
      showToast('监听过滤与超时参数已实时生效');
    } catch (e: any) {
      showToast('设置过滤失败: ' + e.message, false);
    }
  }

  async function clearMonitor() {
    try {
      await api.apiPost('/api/monitor/clear');
      monitorLogs.value = [];
      await fetchMonitor();
      showToast('统计指标与报文记录已重置');
    } catch (e: any) {
      showToast('清空失败: ' + e.message, false);
    }
  }

  return {
    monitorStats,
    monitorFilter,
    monitorLogs,
    monitorAutoRefresh,
    monitorBoxRef,
    qualitySuccessRate,
    fetchMonitor,
    applyMonitorFilter,
    clearMonitor,
  };
}
