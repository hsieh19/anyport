import { ref, reactive, computed, onMounted, onUnmounted } from 'vue';
import { useDeviceStore } from '@/stores/deviceStore';
import { fetchCloudMqttConfig } from '@/services/cloudConfigService';
import {
  createGatewayApi,
  STORAGE_KEY_API_BASE,
  STORAGE_KEY_BRIDGE_PORT,
} from '../services/gatewayApi';
import { useGatewaySim } from './useGatewaySim';
import { useGatewayMonitor } from './useGatewayMonitor';
import { useGatewayScan } from './useGatewayScan';
import { useGatewayOta } from './useGatewayOta';
import type { GatewaySysStatus } from '../types';

export function useGatewayConsole() {
  const deviceStore = useDeviceStore();

  const rawSavedBase = localStorage.getItem(STORAGE_KEY_API_BASE) || 'http://192.168.4.1';
  let initProto: 'http://' | 'https://' = 'http://';
  let initHost = '192.168.4.1';
  if (rawSavedBase.startsWith('https://')) {
    initProto = 'https://';
    initHost = rawSavedBase.replace(/^https:\/\//, '');
  } else if (rawSavedBase.startsWith('http://')) {
    initProto = 'http://';
    initHost = rawSavedBase.replace(/^http:\/\//, '');
  } else {
    initHost = rawSavedBase;
  }

  const gwProtocol = ref<'http://' | 'https://'>(initProto);
  const gwHost = ref<string>(initHost);
  const bridgePort = ref(Number(localStorage.getItem(STORAGE_KEY_BRIDGE_PORT)) || 8081);
  const isHttpsPage = window.location.protocol === 'https:';
  const useBridgeProxy = ref(isHttpsPage);
  const isOnline = ref(false);
  const isConnecting = ref(false);
  const netLatencyMs = ref<number | string>('--');
  const lastSyncTime = ref('--');

  // 导航 Tab 状态
  const mainTab = ref<'network' | 'mode' | 'ota'>('network');
  const netTab = ref<'wifi' | 'w5500' | 'rs485'>('wifi');

  // 诊断弹窗
  const showTelemetryModal = ref(false);
  const isRetestingTel = ref(false);

  // 重启轮询与 DHCP 新 IP 上报弹窗状态
  const isRebooting = ref(false);
  const dhcpReportModal = reactive({
    show: false,
    ssid: '',
    wifiIp: '',
    wifiMask: '',
    wifiGw: '',
    wifiDns: '',
  });

  // Toast 提示
  const toastState = reactive({
    show: false,
    msg: '',
    ok: true,
    timer: 0 as any,
  });

  function showToast(msg: string, ok = true) {
    toastState.msg = msg;
    toastState.ok = ok;
    toastState.show = true;
    if (toastState.timer) clearTimeout(toastState.timer);
    toastState.timer = setTimeout(() => {
      toastState.show = false;
    }, 3200);
  }

  const api = createGatewayApi({
    gwProtocol,
    gwHost,
    bridgePort,
    isHttpsPage,
    useBridgeProxy,
  });

  function applyReportedWifiIp(connectNow = false) {
    if (!dhcpReportModal.wifiIp) return;
    gwProtocol.value = 'http://';
    gwHost.value = dhcpReportModal.wifiIp;
    localStorage.setItem(STORAGE_KEY_API_BASE, api.normalizedBase());
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(dhcpReportModal.wifiIp).catch(() => {});
    }
    dhcpReportModal.show = false;
    showToast(`已填入新网关地址 http://${dhcpReportModal.wifiIp} 并复制 IP`);
    if (connectNow) {
      connectDevice();
    }
  }

  // 网关实时状态遥测 (/api/sys/status)
  const sysStatus = reactive<GatewaySysStatus>({
    version: '--',
    mode: 0,
    rs485Channel: 0,
    gatewayName: 'AnyPort 网关',
    wifiConnected: false,
    mqttConnected: null,
    wifiIp: '0.0.0.0',
    wifiMask: '',
    wifiGw: '',
    wifiDns: '',
    wifiIsStatic: false,
    ethLink: false,
    ethIp: '0.0.0.0',
    ethMask: '',
    ethGw: '',
    ethDns: '',
    rssi: 0,
    chipTemp: null,
    ram: 0,
    flash: 0,
    uptime: 0,
    busLatencyMs: 0,
    master1Frames: 0,
    master2Frames: 0,
    busCrcErrors: 0,
  });

  // 全量配置表单 (/api/config)
  const form = reactive({
    gatewayName: 'AnyPort 网关',
    workMode: 0,
    rs485Channel: 0,
    otaApi: '',
    savedOtaApi: '',
    wifiIpMode: 'dhcp' as 'dhcp' | 'static',
    wifi: {
      ssid: '',
      password: '',
      ip: '',
      mask: '',
      gateway: '',
      dns: '',
    },
    eth: {
      ip: '',
      mask: '',
      gateway: '',
      dns: '',
    },
    rs485_1: {
      baud: 9600,
      dataBits: 8,
      parity: 0,
      stopBits: 1,
    },
    rs485_2: {
      baud: 9600,
      dataBits: 8,
      parity: 0,
      stopBits: 1,
    },
    mqtt: {
      host: '',
      port: 443,
      path: '/',
      topicPrefix: '',
      username: '',
      password: '',
      siteId: '',
      gatewayId: '',
    },
    bridge: {
      direction: 0,
      mode: 0,
      slaveId: 1,
      netInterface: 0,
      tcpPort: 502,
      targetIp: '',
      targetPort: 502,
    },
    ethWifi: {
      direction: 0,
      protocol: 0,
      listenPort: 502,
      targetIp: '',
      targetPort: 502,
    },
    dualMaster: {
      proxyMode: 0,
      slaveId: 1,
      wifiPort: 9502,
      masterTimeout: 1000,
      heartbeatInterval: 30,
    },
  });

  // 组合子域模块
  const sim = useGatewaySim({
    api,
    getActiveRs485: () => (form.rs485Channel === 1 ? form.rs485_2 : form.rs485_1),
    showToast,
  });

  const monitor = useGatewayMonitor({ api, showToast });
  const scan = useGatewayScan({ api, showToast });
  const ota = useGatewayOta({
    api,
    sysStatus,
    otaApiRef: () => form.otaApi,
    isHttpsPage,
    onReconnect: connectDevice,
    showToast,
  });

  // 云端 MQTT 提取状态
  const syncCode = ref('');
  const syncLoading = ref(false);
  const syncMsg = ref('');
  const syncOk = ref(true);

  // 从 deviceStore 已发现的 MQTT 网关中提取可用局域网 IP 供快捷填入
  const discoveredGatewayIps = computed(() => {
    const list: { label: string; url: string }[] = [];
    for (const gw of deviceStore.gateways || []) {
      const wifiIp = gw.config?.wifiIp;
      const ethIp = gw.config?.ethIp;
      if (wifiIp && wifiIp !== '0.0.0.0') {
        list.push({
          label: `${gw.siteId}/${gw.gatewayId} (WiFi: ${wifiIp})`,
          url: `http://${wifiIp}`,
        });
      }
      if (ethIp && ethIp !== '0.0.0.0') {
        list.push({
          label: `${gw.siteId}/${gw.gatewayId} (ETH: ${ethIp})`,
          url: `http://${ethIp}`,
        });
      }
    }
    return list;
  });

  function onSelectDiscoveredGateway(e: Event) {
    const target = e.target as HTMLSelectElement;
    const val = target.value;
    if (!val) return;
    if (val.startsWith('https://')) {
      gwProtocol.value = 'https://';
      gwHost.value = val.replace(/^https:\/\//, '');
    } else {
      gwProtocol.value = 'http://';
      gwHost.value = val.replace(/^http:\/\//, '');
    }
    connectDevice();
  }

  function formatUptime(sec: number): string {
    const s = Number(sec) || 0;
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (d > 0) return `${d}天 ${h}小时 ${m}分`;
    if (h > 0) return `${h}小时 ${m}分 ${rem}秒`;
    if (m > 0) return `${m}分 ${rem}秒`;
    return `${rem}秒`;
  }

  const activeChannelLabel = computed(() => {
    if (sysStatus.mode === 6) return '双通道(485-1+485-2)';
    if (sysStatus.mode === 5) return '无(纯网络桥接)';
    return sysStatus.rs485Channel === 1 ? '485-2(从站)' : '485-1(主站)';
  });

  const mqttBrokerStatus = computed<{
    state: 'online' | 'offline' | 'inactive' | 'standby';
    text: string;
    detail: string;
  }>(() => {
    if (!isOnline.value) {
      return {
        state: 'offline',
        text: '网关未连接',
        detail: '尚未连接到网关 HTTP 控制台',
      };
    }

    if (sysStatus.mode !== 0) {
      return {
        state: 'inactive',
        text: '当前未运行 MQTT 模式',
        detail: '请保存并重启切换至「0 - MQTT 网关模式」后生效',
      };
    }

    const hostLabel = form.mqtt.host
      ? `${form.mqtt.host}:${form.mqtt.port || 443}`
      : 'Broker';

    if (typeof sysStatus.mqttConnected === 'boolean') {
      if (sysStatus.mqttConnected) {
        return {
          state: 'online',
          text: '已连接 Broker',
          detail: `硬件已成功连接至 ${hostLabel}`,
        };
      }
      return {
        state: 'offline',
        text: '未连接 Broker',
        detail: `硬件尚未连上 ${hostLabel}，请检查 Broker 地址、端口(8883/1883)及账号密码`,
      };
    }

    const matchedGw = (deviceStore.gateways || []).find((g) => {
      const idMatch =
        form.mqtt.siteId &&
        form.mqtt.gatewayId &&
        g.siteId === form.mqtt.siteId.trim() &&
        g.gatewayId === form.mqtt.gatewayId.trim();
      const ipMatch =
        (sysStatus.wifiIp &&
          sysStatus.wifiIp !== '0.0.0.0' &&
          g.config?.wifiIp === sysStatus.wifiIp) ||
        (sysStatus.ethIp &&
          sysStatus.ethIp !== '0.0.0.0' &&
          g.config?.ethIp === sysStatus.ethIp);
      return idMatch || ipMatch;
    });

    if (matchedGw) {
      return matchedGw.online
        ? {
            state: 'online',
            text: '已连接 Broker',
            detail: `已收到网关 ${matchedGw.siteId}/${matchedGw.gatewayId} 的 Broker 在线心跳`,
          }
        : {
            state: 'offline',
            text: '未连接 Broker (离线)',
            detail: `网关在 Broker 上的状态为离线`,
          };
    }

    return {
      state: 'standby',
      text: '升级固件至 v2.3+ 或在调试页连接 Broker 可直接检测状态',
      detail: '当前 v2.2 固件未直接上报 mqttConnected 字段',
    };
  });

  function applyStatusPayload(s: any, latMs: number) {
    isOnline.value = true;
    netLatencyMs.value = latMs;
    lastSyncTime.value = new Date().toLocaleString('zh-CN', { hour12: false });

    sysStatus.version = s.version || '--';
    sysStatus.mode = s.mode ?? 0;
    sysStatus.rs485Channel = s.rs485Channel ?? 0;
    sysStatus.gatewayName = s.gatewayName || 'AnyPort 网关';
    sysStatus.wifiConnected = !!s.wifiConnected;
    sysStatus.mqttConnected =
      typeof s.mqttConnected === 'boolean' ? s.mqttConnected : null;
    sysStatus.wifiIp = s.wifiIp || '0.0.0.0';
    sysStatus.wifiMask = s.wifiMask || '';
    sysStatus.wifiGw = s.wifiGw || '';
    sysStatus.wifiDns = s.wifiDns || '';
    sysStatus.wifiIsStatic = !!s.wifiIsStatic;
    sysStatus.ethLink = !!s.ethLink;
    sysStatus.ethIp = s.ethIp || '0.0.0.0';
    sysStatus.ethMask = s.ethMask || '';
    sysStatus.ethGw = s.ethGw || '';
    sysStatus.ethDns = s.ethDns || '';
    sysStatus.rssi = s.rssi || 0;
    sysStatus.chipTemp = s.chipTemp !== undefined ? s.chipTemp : null;
    sysStatus.ram = s.ram || 0;
    sysStatus.flash = s.flash || 0;
    sysStatus.uptime = s.uptime || 0;
    sysStatus.busLatencyMs = s.busLatencyMs || 0;
    sysStatus.master1Frames = s.master1Frames || 0;
    sysStatus.master2Frames = s.master2Frames || 0;
    sysStatus.busCrcErrors = s.busCrcErrors || 0;
  }

  async function refreshStatus() {
    try {
      const t0 = performance.now();
      const s = await api.apiGet('/api/sys/status');
      const lat = Math.max(1, Math.round(performance.now() - t0));
      applyStatusPayload(s, lat);
    } catch {
      isOnline.value = false;
    }
  }

  function applyConfigPayload(c: any, s: any) {
    form.gatewayName = c.gatewayName || c.dualMaster?.gatewayName || 'AnyPort 网关';
    form.workMode = c.workMode !== undefined ? c.workMode : 0;
    form.rs485Channel = c.rs485Channel === 1 ? 1 : 0;

    const rawOta =
      c.otaApi && !c.otaApi.includes('your-firmware-worker.workers.dev') ? c.otaApi : '';
    form.otaApi = rawOta;
    form.savedOtaApi = rawOta;

    if (c.rs485_1) {
      form.rs485_1.baud = c.rs485_1.baud || 9600;
      form.rs485_1.dataBits = c.rs485_1.dataBits || 8;
      form.rs485_1.parity = c.rs485_1.parity || 0;
      form.rs485_1.stopBits = c.rs485_1.stopBits || 1;
    } else if (c.transparent) {
      form.rs485_1.baud = c.transparent.baud || 9600;
      form.rs485_1.dataBits = c.transparent.dataBits || 8;
      form.rs485_1.parity = c.transparent.parity || 0;
      form.rs485_1.stopBits = c.transparent.stopBits || 1;
    }

    if (c.rs485_2) {
      form.rs485_2.baud = c.rs485_2.baud || 9600;
      form.rs485_2.dataBits = c.rs485_2.dataBits || 8;
      form.rs485_2.parity = c.rs485_2.parity || 0;
      form.rs485_2.stopBits = c.rs485_2.stopBits || 1;
    }

    form.wifi.ssid = c.wifi?.ssid || '';
    form.wifi.password = c.wifi?.password || '';
    const isStatic = !!(c.wifi?.ip && c.wifi?.mask) || !!s.wifiIsStatic;
    form.wifiIpMode = isStatic ? 'static' : 'dhcp';
    if (isStatic) {
      form.wifi.ip = c.wifi?.ip || '';
      form.wifi.mask = c.wifi?.mask || '';
      form.wifi.gateway = c.wifi?.gateway || '';
      form.wifi.dns = c.wifi?.dns || '';
    } else {
      const showRuntime = !!s.wifiConnected;
      form.wifi.ip = showRuntime && s.wifiIp && s.wifiIp !== '0.0.0.0' ? s.wifiIp : '';
      form.wifi.mask = showRuntime ? s.wifiMask || '' : '';
      form.wifi.gateway = showRuntime ? s.wifiGw || '' : '';
      form.wifi.dns = showRuntime && s.wifiDns && s.wifiDns !== '0.0.0.0' ? s.wifiDns : '';
    }

    // W5500 仅支持静态 IP (固件无以太网 DHCP)，表单严格以持久化配置为准，
    // 避免未配置时回填网卡库推算的伪地址 (如网关 0.0.0.1) 并被保存回设备
    form.eth.ip = c.eth?.ip || '';
    form.eth.mask = c.eth?.mask || '';
    form.eth.gateway = c.eth?.gateway || '';
    form.eth.dns = c.eth?.dns || '';

    form.mqtt.host = c.mqtt?.host || '';
    form.mqtt.port = c.mqtt?.port || 443;
    form.mqtt.path = c.mqtt?.path || '/';
    form.mqtt.username = c.mqtt?.username || '';
    form.mqtt.password = c.mqtt?.password || '';
    form.mqtt.topicPrefix = c.mqtt?.topicPrefix || '';
    form.mqtt.siteId = c.mqtt?.siteId || '';
    form.mqtt.gatewayId = c.mqtt?.gatewayId || '';

    form.bridge.direction = c.bridge?.direction || 0;
    form.bridge.mode = c.bridge?.mode || 0;
    form.bridge.slaveId = c.bridge?.slaveId || 1;
    form.bridge.netInterface = c.bridge?.netInterface || 0;
    form.bridge.tcpPort = c.bridge?.tcpPort || 502;
    form.bridge.targetIp = c.bridge?.targetIp || '';
    form.bridge.targetPort = c.bridge?.targetPort || 502;

    form.ethWifi.direction = c.ethWifi?.direction || 0;
    form.ethWifi.protocol = c.ethWifi?.protocol || 0;
    form.ethWifi.listenPort = c.ethWifi?.listenPort || 502;
    form.ethWifi.targetIp = c.ethWifi?.targetIp || '';
    form.ethWifi.targetPort = c.ethWifi?.targetPort || 502;

    form.dualMaster.proxyMode = c.dualMaster?.proxyMode === 1 ? 1 : 0;
    form.dualMaster.slaveId = c.dualMaster?.slaveId || 1;
    form.dualMaster.wifiPort = c.dualMaster?.wifiPort || 9502;
    form.dualMaster.masterTimeout = c.dualMaster?.masterTimeout || 1000;
    form.dualMaster.heartbeatInterval = c.dualMaster?.heartbeatInterval || 30;
  }

  async function connectDevice() {
    isConnecting.value = true;
    try {
      const t0 = performance.now();
      const s = await api.apiGet('/api/sys/status');
      const lat = Math.max(1, Math.round(performance.now() - t0));
      applyStatusPayload(s, lat);

      const c = await api.apiGet('/api/config');
      applyConfigPayload(c, s);

      const [sc, regs] = await Promise.all([
        api.apiGet('/api/simConfig'),
        api.apiGet('/api/registers'),
      ]);
      sim.applySimPayload(sc, regs);

      if (form.workMode === 4) {
        await monitor.fetchMonitor(true);
      } else if (form.workMode === 7) {
        await scan.fetchScanStatus();
        await scan.fetchScanResult();
      }

      await ota.syncOtaStatus();
      showToast('已同步网关最新参数');
    } catch (e: any) {
      isOnline.value = false;
      showToast('连接失败: ' + e.message, false);
    } finally {
      isConnecting.value = false;
    }
  }

  async function openTelemetry() {
    showTelemetryModal.value = true;
    await retestTelemetry();
  }

  async function retestTelemetry() {
    isRetestingTel.value = true;
    await refreshStatus();
    isRetestingTel.value = false;
  }

  // 云端一键拉取 MQTT 参数（复用 cloudConfigService）
  async function doCloudSync() {
    const pwd = syncCode.value.trim();
    if (!pwd) {
      syncOk.value = false;
      syncMsg.value = '⚠️ 请输入提取密码';
      return;
    }
    syncLoading.value = true;
    syncOk.value = true;
    syncMsg.value = '⏳ 正在拉取...';
    try {
      const data = await fetchCloudMqttConfig(pwd);
      const urlStr = data.brokerUrl || '';
      if (urlStr) {
        try {
          let norm = urlStr.replace(/^(mqtt|mqtts|ws|wss):\/\//i, 'http://');
          if (!norm.startsWith('http://') && !norm.startsWith('https://')) {
            norm = 'http://' + norm;
          }
          const u = new URL(norm);
          form.mqtt.host = u.hostname;
          const p =
            u.port ||
            (urlStr.startsWith('wss:') || urlStr.startsWith('mqtts:') ? '8883' : '1883');
          form.mqtt.port = Number(p) || 443;
          form.mqtt.path = u.pathname;
        } catch {
          form.mqtt.host = urlStr;
        }
      }
      if (data.username !== undefined) form.mqtt.username = data.username;
      if (data.password !== undefined) form.mqtt.password = data.password;
      if (data.topicPrefix !== undefined) form.mqtt.topicPrefix = data.topicPrefix;
      if (data.siteId !== undefined) form.mqtt.siteId = data.siteId;
      if (data.gatewayId !== undefined) form.mqtt.gatewayId = data.gatewayId;

      syncOk.value = true;
      syncMsg.value = '✨ 提取成功，已填充！';
      showToast('提取成功');
      setTimeout(() => {
        syncCode.value = '';
        syncMsg.value = '';
      }, 3500);
    } catch (err: any) {
      syncOk.value = false;
      syncMsg.value = '⚠️ 失败: ' + err.message;
      showToast('拉取失败: ' + err.message, false);
    } finally {
      syncLoading.value = false;
    }
  }

  // 保存全量配置并重启网关
  async function saveConfig() {
    try {
      if (form.workMode === 1) {
        await sim.saveSimAll();
      }
      const ch = Number(form.rs485Channel) || 0;
      const rs1 = {
        baud: Number(form.rs485_1.baud) || 9600,
        dataBits: Number(form.rs485_1.dataBits) || 8,
        parity: Number(form.rs485_1.parity) || 0,
        stopBits: Number(form.rs485_1.stopBits) || 1,
      };
      const rs2 = {
        baud: Number(form.rs485_2.baud) || 9600,
        dataBits: Number(form.rs485_2.dataBits) || 8,
        parity: Number(form.rs485_2.parity) || 0,
        stopBits: Number(form.rs485_2.stopBits) || 1,
      };
      const actRs = ch === 1 ? rs2 : rs1;
      const gwName = form.gatewayName.trim() || 'AnyPort 网关';
      const isDhcp = form.wifiIpMode === 'dhcp';

      const payload = {
        gatewayName: gwName,
        workMode: Number(form.workMode),
        rs485Channel: ch,
        otaApi: form.otaApi.trim(),
        rs485_1: rs1,
        rs485_2: rs2,
        wifi: {
          ssid: form.wifi.ssid.trim(),
          password: form.wifi.password,
          ip: isDhcp ? '' : form.wifi.ip.trim(),
          mask: isDhcp ? '' : form.wifi.mask.trim(),
          gateway: isDhcp ? '' : form.wifi.gateway.trim(),
          dns: isDhcp ? '' : form.wifi.dns.trim(),
        },
        eth: {
          ip: form.eth.ip.trim(),
          mask: form.eth.mask.trim(),
          gateway: form.eth.gateway.trim(),
          dns: form.eth.dns.trim(),
        },
        mqtt: {
          host: form.mqtt.host.trim(),
          port: Number(form.mqtt.port) || 443,
          path: form.mqtt.path.trim(),
          username: form.mqtt.username.trim(),
          password: form.mqtt.password,
          topicPrefix: form.mqtt.topicPrefix.trim(),
          siteId: form.mqtt.siteId.trim(),
          gatewayId: form.mqtt.gatewayId.trim(),
        },
        transparent: {
          baud: actRs.baud,
          dataBits: actRs.dataBits,
          parity: actRs.parity,
          stopBits: actRs.stopBits,
        },
        bridge: {
          direction: Number(form.bridge.direction),
          mode: Number(form.bridge.mode),
          slaveId: Number(form.bridge.slaveId) || 1,
          netInterface: Number(form.bridge.netInterface),
          tcpPort: Number(form.bridge.tcpPort) || 502,
          targetIp: form.bridge.targetIp.trim(),
          targetPort: Number(form.bridge.targetPort) || 502,
          baud: actRs.baud,
          dataBits: actRs.dataBits,
          parity: actRs.parity,
          stopBits: actRs.stopBits,
        },
        ethWifi: {
          direction: Number(form.ethWifi.direction),
          protocol: Number(form.ethWifi.protocol),
          listenPort: Number(form.ethWifi.listenPort) || 502,
          targetIp: form.ethWifi.targetIp.trim(),
          targetPort: Number(form.ethWifi.targetPort) || 502,
        },
        dualMaster: {
          gatewayName: gwName,
          proxyMode: Number(form.dualMaster.proxyMode) === 1 ? 1 : 0,
          slaveId: Number(form.dualMaster.slaveId) || 1,
          baud: rs1.baud,
          dataBits: rs1.dataBits,
          parity: rs1.parity,
          stopBits: rs1.stopBits,
          wifiPort: Number(form.dualMaster.wifiPort) || 9502,
          masterTimeout: Number(form.dualMaster.masterTimeout) || 1000,
          heartbeatInterval: Number(form.dualMaster.heartbeatInterval) || 30,
        },
      };

      await api.apiPost('/api/config', payload);
      showToast('配置已提交，网关正在重启并连接网络，请稍候...');
      await waitForRebootAndReportIp(payload.wifi.ssid, isDhcp, payload.wifi.ip);
    } catch (e: any) {
      showToast('保存失败: ' + e.message, false);
    }
  }

  // 重启后持续轮询网关状态，连上 WiFi 后自动回显并上报新分配的局域网 IP
  async function waitForRebootAndReportIp(targetSsid: string, isDhcp: boolean, staticIp: string) {
    isRebooting.value = true;
    isOnline.value = false;

    await new Promise((r) => setTimeout(r, 2500));

    const maxAttempts = 22;
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const t0 = performance.now();
        const s = await api.apiGet('/api/sys/status');
        const lat = Math.max(1, Math.round(performance.now() - t0));
        applyStatusPayload(s, lat);

        await connectDevice();

        if (
          s.wifiConnected &&
          s.wifiIp &&
          s.wifiIp !== '0.0.0.0' &&
          s.wifiIp !== '192.168.4.1'
        ) {
          dhcpReportModal.ssid = targetSsid || form.wifi.ssid || 'WiFi';
          dhcpReportModal.wifiIp = s.wifiIp;
          dhcpReportModal.wifiMask = s.wifiMask || '255.255.255.0';
          dhcpReportModal.wifiGw = s.wifiGw || '--';
          dhcpReportModal.wifiDns = s.wifiDns || '--';
          dhcpReportModal.show = true;
        } else if (!isDhcp && staticIp) {
          showToast(`网关已重启，静态 IP 已设为 ${staticIp}`);
        } else if (targetSsid && !s.wifiConnected) {
          showToast('网关已重启，但未能连入指定 WiFi，已回退至 AP 热点模式', false);
        }
        isRebooting.value = false;
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }

    isRebooting.value = false;
    if (!isDhcp && staticIp) {
      gwProtocol.value = 'http://';
      gwHost.value = staticIp;
      localStorage.setItem(STORAGE_KEY_API_BASE, api.normalizedBase());
      showToast(`网关已重启，地址已自动切换为静态 IP ${staticIp}（若不可达可在 3 分钟内连 anyport 热点 192.168.4.1 排查）`);
    } else {
      showToast('原地址响应超时（若 DHCP 分配了新 IP，可在 3 分钟内连接 anyport 热点访问 192.168.4.1 查看最新 IP）', false);
    }
  }

  let statusTimer: any = null;
  let monitorTimer: any = null;
  let scanTimer: any = null;

  onMounted(() => {
    connectDevice();
    statusTimer = setInterval(refreshStatus, 5000);
    monitorTimer = setInterval(() => {
      if (
        isOnline.value &&
        monitor.monitorAutoRefresh.value &&
        mainTab.value === 'mode' &&
        form.workMode === 4
      ) {
        monitor.fetchMonitor();
      }
    }, 1500);
    scanTimer = setInterval(async () => {
      if (
        isOnline.value &&
        mainTab.value === 'mode' &&
        form.workMode === 7 &&
        scan.scanStatus.state === 'running'
      ) {
        await scan.fetchScanStatus();
        await scan.fetchScanResult();
      }
    }, 800);
  });

  onUnmounted(() => {
    if (statusTimer) clearInterval(statusTimer);
    if (monitorTimer) clearInterval(monitorTimer);
    if (scanTimer) clearInterval(scanTimer);
    if (toastState.timer) clearTimeout(toastState.timer);
  });

  return {
    gwProtocol,
    gwHost,
    isHttpsPage,
    useBridgeProxy,
    isOnline,
    isConnecting,
    netLatencyMs,
    lastSyncTime,
    mainTab,
    netTab,
    showTelemetryModal,
    isRetestingTel,
    isRebooting,
    dhcpReportModal,
    toastState,
    sysStatus,
    form,
    ...sim,
    ...monitor,
    ...scan,
    ...ota,
    syncCode,
    syncLoading,
    syncMsg,
    syncOk,
    discoveredGatewayIps,
    activeChannelLabel,
    mqttBrokerStatus,
    applyReportedWifiIp,
    onSelectDiscoveredGateway,
    formatUptime,
    connectDevice,
    openTelemetry,
    retestTelemetry,
    doCloudSync,
    saveConfig,
  };
}

export type GatewayConsoleContext = ReturnType<typeof useGatewayConsole>;
