import { marked } from 'marked';

/**
 * 清洗渲染后的 HTML，移除脚本、危险嵌入标签及内联事件处理器，防止 XSS
 */
function sanitizeHtml(html: string): string {
  return html
    .replace(/<(script|iframe|object|embed|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
}

/**
 * 将 Markdown 字符串渲染为安全 HTML
 * 开启 GFM (GitHub Flavored Markdown) 并保持换行友好
 */
export function renderMarkdown(content: string | null | undefined): string {
  if (!content || typeof content !== 'string') {
    return '';
  }

  try {
    const rawHtml = marked.parse(content, {
      async: false,
      gfm: true,
      breaks: true,
    }) as string;
    return sanitizeHtml(rawHtml);
  } catch (err) {
    console.error('Failed to parse markdown:', err);
    return content;
  }
}
