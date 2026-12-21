import { reactive, ref } from 'vue';
import type { GatewayApiClient } from '../services/gatewayApi';
import type { ScanSlaveItem, ScanRegisterItem, ScanStatus } from '../types';

export function useGatewayScan(deps: {
  api: GatewayApiClient;
  showToast: (msg: string, ok?: boolean) => void;
}) {
  const { api, showToast } = deps;

  const scanForm = reactive({
    protocol: 0, // 0: RTU, 1: TCP
    scanType: 1, // 0: 从站 ID 扫描, 1: 寄存器扫描
    targetIp: '',
    targetPort: 502,
    netInterface: 0, // 0: Auto, 1: W5500, 2: WiFi
    startSlaveId: 1,
    endSlaveId: 32,
    probeFuncCode: 3,
    probeAddr: 0,
    slaveId: 1,
    funcCode: 3,
    startAddr: 0,
    endAddr: 99,
    batchSize: 32,
    adaptiveSplit: true,
    timeoutMs: 350,
    intervalMs: 10,
  });

  const scanStatus = reactive<ScanStatus>({
    state: 'idle',
    protocol: 0,
    scanType: 1,
    totalSteps: 0,
    doneSteps: 0,
    percent: 0,
    currentTarget: 0,
    elapsedMs: 0,
    timeoutCount: 0,
    errorCount: 0,
    truncated: false,
    errorMessage: '',
    slaveCount: 0,
    registerCount: 0,
  });

  const scanSlaves = ref<ScanSlaveItem[]>([]);
  const scanRegisters = ref<ScanRegisterItem[]>([]);
  const scanBusy = ref(false);

  async function fetchScanStatus() {
    try {
      const d = await api.apiGet('/api/scan/status');
      if (d) {
        Object.assign(scanStatus, d);
      }
    } catch {
      // 轮询静默失败
    }
  }

  async function fetchScanResult() {
    try {
      const d = await api.apiGet('/api/scan/result');
      if (d) {
        scanSlaves.value = Array.isArray(d.slaves) ? d.slaves : [];
        scanRegisters.value = Array.isArray(d.registers) ? d.registers : [];
      }
    } catch {
      // 静默失败
    }
  }

  async function startScan() {
    scanBusy.value = true;
    try {
      await api.apiPost('/api/scan/start', {
        protocol: Number(scanForm.protocol) || 0,
        scanType: Number(scanForm.scanType) || 0,
        targetIp: scanForm.targetIp.trim(),
        targetPort: Number(scanForm.targetPort) || 502,
        netInterface: Number(scanForm.netInterface) || 0,
        startSlaveId: Number(scanForm.startSlaveId) || 1,
        endSlaveId: Number(scanForm.endSlaveId) || 32,
        probeFuncCode: Number(scanForm.probeFuncCode) || 3,
        probeAddr: Number(scanForm.probeAddr) || 0,
        slaveId: Number(scanForm.slaveId) || 1,
        funcCode: Number(scanForm.funcCode) || 3,
        startAddr: Number(scanForm.startAddr) || 0,
        endAddr: Number(scanForm.endAddr) || 0,
        batchSize: Number(scanForm.batchSize) || 32,
        adaptiveSplit: !!scanForm.adaptiveSplit,
        timeoutMs: Number(scanForm.timeoutMs) || 350,
        intervalMs: Number(scanForm.intervalMs) || 0,
      });
      scanSlaves.value = [];
      scanRegisters.value = [];
      await fetchScanStatus();
      showToast('已启动扫描');
    } catch (e: any) {
      showToast('启动扫描失败: ' + e.message, false);
    } finally {
      scanBusy.value = false;
    }
  }

  async function stopScan() {
    scanBusy.value = true;
    try {
      await api.apiPost('/api/scan/stop');
      await fetchScanStatus();
      await fetchScanResult();
      showToast('扫描已停止，已保留当前扫描结果');
    } catch (e: any) {
      showToast('停止扫描失败: ' + e.message, false);
    } finally {
      scanBusy.value = false;
    }
  }

  function selectScannedSlave(id: number) {
    scanForm.scanType = 1;
    scanForm.slaveId = id;
    showToast(`已填入从站 ID ${id}，可配置地址范围后开始扫描寄存器`);
  }

  return {
    scanForm,
    scanStatus,
    scanSlaves,
    scanRegisters,
    scanBusy,
    fetchScanStatus,
    fetchScanResult,
    startScan,
    stopScan,
    selectScannedSlave,
  };
}
