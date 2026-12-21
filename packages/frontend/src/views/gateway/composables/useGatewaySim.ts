import { reactive, ref } from 'vue';
import type { GatewayApiClient } from '../services/gatewayApi';
import type { SimRegisterItem } from '../types';

export function useGatewaySim(deps: {
  api: GatewayApiClient;
  getActiveRs485: () => { baud: number; dataBits: number; parity: number; stopBits: number };
  showToast: (msg: string, ok?: boolean) => void;
}) {
  const { api, getActiveRs485, showToast } = deps;

  const simConfig = reactive({
    rtuEnabled: true,
    unitId: 1,
    tcpEnabled: true,
    tcpUnitId: 1,
    tcpPort: 502,
    netInterface: 0,
  });

  const simRegisters = ref<SimRegisterItem[]>([]);

  function is32BitType(t: number): boolean {
    return t === 2 || t === 3 || t === 4;
  }

  function onRegTypeChange(reg: SimRegisterItem) {
    if (!is32BitType(reg.type)) {
      reg.endian = 0;
    }
  }

  function addRegRow() {
    simRegisters.value.push({
      addr: 40001,
      name: 'Var',
      type: 0,
      endian: 0,
      targetVal: 0,
      val: 0,
      isDyn: false,
      range: '0~100',
      dynInterval: 1,
      dynMode: 0,
    });
  }

  function removeRegRow(idx: number) {
    simRegisters.value.splice(idx, 1);
  }

  function applySimPayload(sc: any, regs: any) {
    simConfig.rtuEnabled = !!sc?.rtuEnabled;
    simConfig.unitId = sc?.unitId ?? 1;
    simConfig.tcpEnabled = !!sc?.tcpEnabled;
    simConfig.tcpUnitId = sc?.tcpUnitId ?? 1;
    simConfig.tcpPort = sc?.tcpPort ?? 502;
    simConfig.netInterface = sc?.netInterface ?? 0;

    simRegisters.value = (Array.isArray(regs) ? regs : []).map((r: any) => ({
      addr: r.addr ?? 40001,
      name: r.name ?? 'Var',
      type: r.type ?? 0,
      endian: [2, 3, 4].includes(r.type ?? 0) ? r.endian ?? 0 : 0,
      targetVal: r.targetVal ?? 0,
      val: r.val ?? 0,
      isDyn: !!r.isDyn,
      range: `${r.min ?? 0}~${r.max ?? 100}`,
      dynInterval: r.dynInterval ?? 1,
      dynMode: r.dynMode ?? 0,
    }));
  }

  async function saveSimAll() {
    try {
      const payloadRegs = simRegisters.value.map((r) => {
        const rng = String(r.range || '0~100').split('~');
        return {
          addr: Number(r.addr) || 40001,
          name: r.name || 'Var',
          type: Number(r.type) || 0,
          endian: is32BitType(Number(r.type)) ? Number(r.endian) || 0 : 0,
          targetVal: parseFloat(String(r.targetVal || 0)),
          val: parseFloat(String(r.targetVal || 0)),
          isDyn: !!r.isDyn,
          min: parseFloat(rng[0] || '0'),
          max: parseFloat(rng[1] || '100'),
          dynInterval: Number(r.dynInterval) || 1,
          dynMode: Number(r.dynMode) || 0,
        };
      });
      await api.apiPost('/api/registers', payloadRegs);

      const actRs = getActiveRs485();
      await api.apiPost('/api/simConfig', {
        rtuEnabled: !!simConfig.rtuEnabled,
        unitId: Number(simConfig.unitId) || 1,
        baud: actRs.baud,
        dataBits: actRs.dataBits,
        parity: actRs.parity,
        stopBits: actRs.stopBits,
        tcpEnabled: !!simConfig.tcpEnabled,
        tcpUnitId: Number(simConfig.tcpUnitId) || 1,
        tcpPort: Number(simConfig.tcpPort) || 502,
        netInterface: Number(simConfig.netInterface) || 0,
      });
      showToast('模拟器配置已保存');
    } catch (e: any) {
      showToast('保存模拟器失败: ' + e.message, false);
    }
  }

  return {
    simConfig,
    simRegisters,
    is32BitType,
    onRegTypeChange,
    addRegRow,
    removeRegRow,
    applySimPayload,
    saveSimAll,
  };
}
