import type { Ref } from 'vue';

export const STORAGE_KEY_API_BASE = 'anyport_gw_api_base';
export const STORAGE_KEY_BRIDGE_PORT = 'anyport_bridge_port';

export interface GatewayApiClient {
  normalizedBase: () => string;
  apiGet: (path: string) => Promise<any>;
  apiPost: (path: string, body?: any) => Promise<any>;
  postFirmwareMultipart: (
    path: string,
    blob: Blob,
    filename: string,
    onProgress: (pct: number) => void
  ) => Promise<any>;
}

/**
 * 创建网关 HTTP 通信客户端，自动处理 HTTPS 页面下的本地 Bridge 代理穿透
 */
export function createGatewayApi(options: {
  gwProtocol: Ref<'http://' | 'https://'>;
  gwHost: Ref<string>;
  bridgePort: Ref<number>;
  isHttpsPage: boolean;
  useBridgeProxy: Ref<boolean>;
}): GatewayApiClient {
  const { gwProtocol, gwHost, bridgePort, isHttpsPage, useBridgeProxy } = options;

  function normalizedBase(): string {
    let host = gwHost.value.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (!host) host = '192.168.4.1';
    return `${gwProtocol.value}${host}`;
  }

  function buildRequestUrl(path: string): string {
    const targetUrl = normalizedBase() + path;
    localStorage.setItem(STORAGE_KEY_API_BASE, normalizedBase());
    if (isHttpsPage) {
      useBridgeProxy.value = true;
      return `http://127.0.0.1:${bridgePort.value}/proxy?url=${encodeURIComponent(targetUrl)}`;
    }
    useBridgeProxy.value = false;
    return targetUrl;
  }

  async function gwFetch(path: string, init: RequestInit = {}): Promise<any> {
    const reqUrl = buildRequestUrl(path);
    try {
      const r = await fetch(reqUrl, init);
      const data = await r.json().catch(() => ({}));
      if (!r.ok || data?.ok === false) {
        throw new Error(data?.error || `HTTP ${r.status}`);
      }
      return data;
    } catch (err: any) {
      if (isHttpsPage && err?.message?.includes('Failed to fetch')) {
        throw new Error(
          `无法连接本地 Bridge 代理 (127.0.0.1:${bridgePort.value})，请确认已启动 anyport-bridge.exe`
        );
      }
      throw err;
    }
  }

  function apiGet(path: string) {
    return gwFetch(path, { method: 'GET' });
  }

  function apiPost(path: string, body: any = {}) {
    return gwFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  function postFirmwareMultipart(
    path: string,
    blob: Blob,
    filename: string,
    onProgress: (pct: number) => void
  ): Promise<any> {
    const reqUrl = buildRequestUrl(path);
    return new Promise((resolve, reject) => {
      const fd = new FormData();
      fd.append('file', blob, filename);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', reqUrl, true);
      xhr.timeout = 120000;

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
        }
      };

      xhr.onload = () => {
        let data: any = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && data?.ok !== false) {
          resolve(data);
        } else {
          reject(new Error(data?.error || `HTTP ${xhr.status}`));
        }
      };
      xhr.onerror = () =>
        reject(
          new Error(
            isHttpsPage
              ? `无法连接本地 Bridge 代理 (127.0.0.1:${bridgePort.value}) 或网关已断开`
              : '网络错误，无法连接网关'
          )
        );
      xhr.ontimeout = () => reject(new Error('固件上传超时，请检查网络连接'));
      xhr.send(fd);
    });
  }

  return { normalizedBase, apiGet, apiPost, postFirmwareMultipart };
}
