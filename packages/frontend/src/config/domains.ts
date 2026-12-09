/**
 * 外部服务域名与基础地址统一配置
 * 优先读取构建期环境变量 VITE_ROOT_DOMAIN（可在 Cloudflare Pages / GitHub Actions 中配置）
 * 未配置时默认使用 anyport.cc
 */
export const ROOT_DOMAIN =
  import.meta.env.VITE_ROOT_DOMAIN?.trim() || "anyport.cc";

export const DOMAINS = {
  update: `https://update.${ROOT_DOMAIN}`,
  flash: `https://flash.${ROOT_DOMAIN}`,
} as const;
