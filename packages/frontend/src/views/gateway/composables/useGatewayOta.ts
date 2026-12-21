import { computed, ref } from 'vue';
import { renderMarkdown } from '@/utils/markdown';
import type { GatewayApiClient } from '../services/gatewayApi';
import type { GatewaySysStatus } from '../types';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function useGatewayOta(deps: {
  api: GatewayApiClient;
  sysStatus: GatewaySysStatus;
  otaApiRef: () => string;
  isHttpsPage: boolean;
  onReconnect: () => Promise<void>;
  showToast: (msg: string, ok?: boolean) => void;
}) {
  const { api, sysStatus, otaApiRef, isHttpsPage, onReconnect, showToast } = deps;

  const otaFound = ref(false);
  const otaVersion = ref('');
  const otaChangelog = ref('');
  const otaDownloadUrl = ref('');
  const otaMd5 = ref('');
  const otaStatusHtml = ref('');
  const otaCanRollback = ref(false);
  const otaBackupVersion = ref('');
  const otaUploading = ref(false);
  const otaUploadProgress = ref(0);
  const localFirmwareFile = ref<File | null>(null);
  const localFirmwareError = ref('');
  const renderedOtaChangelog = computed(() => renderMarkdown(otaChangelog.value));

  async function syncOtaStatus() {
    try {
      const otaSt = await api.apiGet('/api/ota/status');
      otaCanRollback.value = !!otaSt?.canRollback;
      otaBackupVersion.value = otaSt?.backupVersion ? String(otaSt.backupVersion) : '';
    } catch {
      otaCanRollback.value = false;
      otaBackupVersion.value = '';
    }
  }

  async function waitForOtaReboot() {
    await new Promise((r) => setTimeout(r, 2500));
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        await api.apiGet('/api/sys/status');
        await onReconnect();
        otaStatusHtml.value = `<span style="color:#10b981;font-weight:600">✅ 网关已重启并恢复在线 (当前运行 v${escapeHtml(sysStatus.version)})</span>`;
        showToast(`固件升级完成，当前版本 v${sysStatus.version}`);
        return;
      } catch {
        // 设备重启中，继续等待
      }
    }
    otaStatusHtml.value =
      '<span style="color:#f59e0b;font-weight:600">⏳ 固件已写入，请点击右上角「连接 / 刷新」确认设备状态</span>';
  }

  async function uploadFirmwareBlob(blob: Blob, filename: string, md5Hex: string) {
    otaUploading.value = true;
    otaUploadProgress.value = 0;
    try {
      const qs = md5Hex ? `?md5=${encodeURIComponent(md5Hex)}` : '';
      otaStatusHtml.value = '<span>⏳ 正在推送固件至网关写入...</span>';
      await api.postFirmwareMultipart('/api/ota/upload' + qs, blob, filename, (pct) => {
        otaUploadProgress.value = pct;
        const hint = isHttpsPage ? '（经 Bridge 代理推送，100% 后等待网关写入）' : '';
        otaStatusHtml.value = `<span>⏳ 正在上传固件至网关: <b>${pct}%</b> ${hint}</span>`;
      });
      otaStatusHtml.value =
        '<span style="color:#10b981;font-weight:600">✅ 固件写入成功，正在等待网关重启上线...</span>';
      showToast('固件写入成功，网关正在重启...');
      otaFound.value = false;
      localFirmwareFile.value = null;
      await waitForOtaReboot();
    } catch (e: any) {
      otaStatusHtml.value = `<span style="color:#ef4444;font-weight:600">❌ 升级失败: ${escapeHtml(String(e.message || e))}</span>`;
      showToast('升级失败: ' + e.message, false);
    } finally {
      otaUploading.value = false;
    }
  }

  async function checkOta() {
    const inputUrl = otaApiRef().trim().replace(/\/+$/, '');
    otaFound.value = false;
    otaDownloadUrl.value = '';
    otaMd5.value = '';

    if (
      !inputUrl ||
      inputUrl.includes('your-firmware-worker.workers.dev') ||
      !inputUrl.startsWith('http')
    ) {
      otaStatusHtml.value =
        '<span style="color:#ef4444;font-weight:600">⚠️ 请先填写有效的 OTA 更新服务地址 (Base URL)</span>';
      showToast('请先配置有效的 OTA 更新服务地址', false);
      return;
    }

    otaStatusHtml.value = '<span>⏳ 正在由控制台向 OTA 服务器检查更新...</span>';
    try {
      const r = await fetch(`${inputUrl}/api/ota/check?project=anyport&chip=ESP32C3`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!d || !d.version) throw new Error('OTA 服务器返回格式无效');

      const remoteVer = String(d.version);
      if (remoteVer !== String(sysStatus.version)) {
        otaFound.value = true;
        otaVersion.value = remoteVer;
        otaChangelog.value = d.changelog || '';
        otaDownloadUrl.value = d.url || '';
        otaMd5.value = d.md5 ? String(d.md5).trim() : '';
        otaStatusHtml.value = `<b style="color:#10b981">🎉 发现新固件 v${escapeHtml(remoteVer)}</b>`;
      } else {
        otaStatusHtml.value = `<span style="color:#10b981;font-weight:600">✅ 已是最新版本 (${escapeHtml(remoteVer)})</span>`;
      }
    } catch (e: any) {
      otaStatusHtml.value = `<span style="color:#ef4444;font-weight:600">❌ 检查失败: ${escapeHtml(String(e.message || e))}</span>`;
      showToast('检查失败: ' + e.message, false);
    }
  }

  async function doOta() {
    if (!otaDownloadUrl.value) {
      showToast('缺少固件下载地址，请重新检查更新', false);
      return;
    }
    if (!confirm(`确认下载并升级至 v${otaVersion.value || '新版本'}？升级期间请勿断电`)) {
      return;
    }

    otaUploading.value = true;
    otaStatusHtml.value = '<span>⏳ 正在从 OTA 服务器下载固件包...</span>';
    try {
      const r = await fetch(otaDownloadUrl.value);
      if (!r.ok) throw new Error(`下载固件失败 HTTP ${r.status}`);
      const blob = await r.blob();
      if (blob.size < 1024) throw new Error('下载的固件文件过小或无效');
      await uploadFirmwareBlob(blob, 'firmware.bin', otaMd5.value);
    } catch (e: any) {
      otaUploading.value = false;
      otaStatusHtml.value = `<span style="color:#ef4444;font-weight:600">❌ 下载或升级失败: ${escapeHtml(String(e.message || e))}</span>`;
      showToast('升级失败: ' + e.message, false);
    }
  }

  async function onSelectLocalFirmware(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    localFirmwareFile.value = null;
    localFirmwareError.value = '';
    if (!file) return;

    if (file.size < 128) {
      localFirmwareError.value = '文件过小，不是有效的固件镜像';
      return;
    }

    const head = new Uint8Array(await file.slice(0, 36).arrayBuffer());
    const magic =
      (head[32]! | (head[33]! << 8) | (head[34]! << 16) | (head[35]! << 24)) >>> 0;
    if (head[0] !== 0xe9 || magic !== 0xabcd5432) {
      localFirmwareError.value =
        '镜像头部校验失败：请选择编译生成的 App 固件 (.bin)，勿选 bootloader 或合并镜像';
      return;
    }
    localFirmwareFile.value = file;
  }

  async function uploadLocalFirmware() {
    const file = localFirmwareFile.value;
    if (!file) {
      showToast('请先选择有效的本地 .bin 固件文件', false);
      return;
    }
    if (
      !confirm(
        `确认上传本地固件「${file.name}」(${(file.size / 1024).toFixed(1)} KB) 并升级？升级期间请勿断电`
      )
    ) {
      return;
    }
    await uploadFirmwareBlob(file, file.name, '');
  }

  async function doRollback() {
    const verLabel = otaBackupVersion.value ? ` (v${otaBackupVersion.value})` : '';
    if (!confirm(`确认回滚至备用分区固件${verLabel}？`)) return;
    try {
      await api.apiPost('/api/ota/rollback');
      showToast('正在回滚并重启...');
    } catch (e: any) {
      showToast('回滚失败: ' + e.message, false);
    }
  }

  return {
    otaFound,
    otaVersion,
    otaChangelog,
    otaStatusHtml,
    otaCanRollback,
    otaBackupVersion,
    otaUploading,
    otaUploadProgress,
    localFirmwareFile,
    localFirmwareError,
    renderedOtaChangelog,
    syncOtaStatus,
    checkOta,
    doOta,
    onSelectLocalFirmware,
    uploadLocalFirmware,
    doRollback,
  };
}
