/**
 * 外部服务域名与基础地址统一配置
 * 如需更换主域名，只需修改 ROOT_DOMAIN 即可
 */
export const ROOT_DOMAIN = "anyport.cc";

export const DOMAINS = {
  update: `https://update.${ROOT_DOMAIN}`,
  flash: `https://flash.${ROOT_DOMAIN}`,
} as const;
