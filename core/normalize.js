import { VIVID_GROUP_COLORS } from './defaults.js';

const STROKE_COLLATOR = new Intl.Collator('zh-Hant-TW-u-co-stroke', {
  numeric: true,
  sensitivity: 'base',
});

const SYSTEM_PROTOCOLS = new Set([
  'edge:',
  'chrome:',
  'chrome-extension:',
  'extension:',
  'about:',
  'devtools:',
  'view-source:',
  'javascript:',
  'data:',
  'blob:',
]);

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_name',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'si',
]);

// Common multi-part public suffixes so rootDomain extracts e.g. example.com.tw instead of com.tw
const MULTI_PART_SUFFIXES = new Set([
  'com.tw', 'org.tw', 'edu.tw', 'gov.tw', 'net.tw', 'idv.tw', 'mil.tw', 'game.tw',
  'co.jp', 'ne.jp', 'or.jp', 'go.jp', 'ac.jp', 'ed.jp', 'gr.jp', 'lg.jp',
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'me.uk', 'net.uk',
  'com.hk', 'org.hk', 'edu.hk', 'gov.hk', 'net.hk', 'idv.hk',
  'com.cn', 'org.cn', 'edu.cn', 'gov.cn', 'net.cn',
  'com.au', 'org.au', 'edu.au', 'gov.au', 'net.au',
  'com.sg', 'org.sg', 'edu.sg', 'gov.sg', 'net.sg',
  'co.kr', 'or.kr', 'go.kr', 'ac.kr', 'ne.kr',
  'com.br', 'org.br', 'gov.br', 'net.br',
  'co.in', 'org.in', 'gov.in', 'net.in', 'ac.in',
  'co.nz', 'org.nz', 'govt.nz', 'net.nz',
  'com.my', 'org.my', 'gov.my', 'net.my', 'edu.my',
]);

// Shared hosting suffixes where keeping the subdomain identifies distinct sites better than collapsing all users
const SHARED_HOST_SUFFIXES = new Set([
  'gitlab.io',
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'web.app',
  'firebaseapp.com',
  'blogspot.com',
  'wordpress.com',
  'azurewebsites.net',
  'herokuapp.com',
  'fly.dev',
  'onrender.com',
  'workers.dev',
]);

const IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;

export function compareByStroke(a, b) {
  const aText = String(a ?? '').trim();
  const bText = String(b ?? '').trim();
  // Put empty labels after non-empty labels so unnamed groups sit at the end of groups
  if (!aText && bText) return 1;
  if (aText && !bText) return -1;
  return STROKE_COLLATOR.compare(aText, bText);
}

export function compareTabsByStroke(a, b) {
  const aLabel = (a?.title || getTabUrl(a)).trim();
  const bLabel = (b?.title || getTabUrl(b)).trim();
  const cmp = compareByStroke(aLabel, bLabel);
  if (cmp !== 0) return cmp;
  const urlCmp = compareByStroke(getTabUrl(a), getTabUrl(b));
  if (urlCmp !== 0) return urlCmp;
  return (a?.id ?? a?.tabId ?? 0) - (b?.id ?? b?.tabId ?? 0);
}

export function getTabUrl(tab) {
  if (!tab) return '';
  return (tab.url || tab.pendingUrl || '').trim();
}

export function safeParseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    return new URL(rawUrl.trim());
  } catch {
    return null;
  }
}

export function isSystemUrl(rawUrl) {
  const url = safeParseUrl(rawUrl);
  if (!url) return true;
  return SYSTEM_PROTOCOLS.has(url.protocol.toLowerCase());
}

export function isGroupableWebUrl(rawUrl) {
  const url = safeParseUrl(rawUrl);
  if (!url) return false;
  const protocol = url.protocol.toLowerCase();
  return protocol === 'http:' || protocol === 'https:';
}

function isSpaHashRoute(hash) {
  return hash.startsWith('#/') || hash.startsWith('#!/');
}

export function normalizeUrlForDedup(rawUrl, mode = 'standard') {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  if (mode === 'strict') {
    return trimmed;
  }

  const url = safeParseUrl(trimmed);
  if (!url) {
    return trimmed;
  }

  // Strip fragment anchors unless it looks like a SPA hash route (#/ or #!/)
  if (url.hash && !isSpaHashRoute(url.hash)) {
    url.hash = '';
  }

  // Normalize redundant trailing slash on non-root paths
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }

  if (mode === 'loose') {
    const keptEntries = [];
    for (const [key, value] of url.searchParams.entries()) {
      const lowerKey = key.toLowerCase();
      if (TRACKING_PARAMS.has(lowerKey) || lowerKey.startsWith('utm_')) {
        continue;
      }
      keptEntries.push([key, value]);
    }
    keptEntries.sort(([aKey, aVal], [bKey, bVal]) => {
      if (aKey !== bKey) return aKey.localeCompare(bKey);
      return aVal.localeCompare(bVal);
    });
    const nextParams = new URLSearchParams();
    for (const [key, value] of keptEntries) {
      nextParams.append(key, value);
    }
    const serialized = nextParams.toString();
    url.search = serialized ? `?${serialized}` : '';
  }

  return url.toString();
}

function isIpOrLocalHost(hostname) {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.startsWith('[') ||
    IPV4_REGEX.test(hostname)
  );
}

export function extractSiteKey(rawUrl, granularity = 'rootDomain') {
  const url = safeParseUrl(rawUrl);
  if (!url) return null;

  const protocol = url.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return null;
  }

  const rawHost = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!rawHost) return null;

  if (isIpOrLocalHost(rawHost)) {
    return rawHost;
  }

  const strippedHost = rawHost.startsWith('www.') && rawHost.length > 4 ? rawHost.slice(4) : rawHost;
  if (granularity === 'hostname') {
    return strippedHost;
  }

  const parts = strippedHost.split('.').filter(Boolean);
  if (parts.length <= 2) {
    return strippedHost;
  }

  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_SUFFIXES.has(lastTwo) || SHARED_HOST_SUFFIXES.has(lastTwo)) {
    return parts.slice(-3).join('.');
  }

  return lastTwo;
}

export function getPrimarySiteLabel(siteKey) {
  if (!siteKey || isIpOrLocalHost(siteKey)) {
    return siteKey || '';
  }
  const parts = siteKey.split('.').filter(Boolean);
  if (parts.length === 0) return siteKey;
  return parts[0].toLowerCase();
}

export function pickDeterministicColor(siteKey) {
  const input = String(siteKey || '');
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = Math.abs(hash) % VIVID_GROUP_COLORS.length;
  return VIVID_GROUP_COLORS[index];
}
