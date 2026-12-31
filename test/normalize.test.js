import assert from 'node:assert/strict';
import test from 'node:test';
import { GROUP_COLORS } from '../core/defaults.js';
import {
  compareByStroke,
  compareTabsByStroke,
  extractSiteKey,
  getPrimarySiteLabel,
  isSystemUrl,
  normalizeUrlForDedup,
  pickDeterministicColor,
} from '../core/normalize.js';

test('normalizeUrlForDedup standard mode strips anchors and trailing slashes while preserving queries and SPA routes', () => {
  assert.equal(
    normalizeUrlForDedup('https://github.com/org/repo/#readme', 'standard'),
    'https://github.com/org/repo'
  );
  assert.equal(
    normalizeUrlForDedup('https://github.com/org/repo', 'standard'),
    'https://github.com/org/repo'
  );
  assert.notEqual(
    normalizeUrlForDedup('https://example.com/item?id=1', 'standard'),
    normalizeUrlForDedup('https://example.com/item?id=2', 'standard')
  );
  assert.notEqual(
    normalizeUrlForDedup('https://app.example.com/#/issues/1', 'standard'),
    normalizeUrlForDedup('https://app.example.com/#/issues/2', 'standard')
  );
  assert.notEqual(
    normalizeUrlForDedup('https://app.example.com/#!/a', 'standard'),
    normalizeUrlForDedup('https://app.example.com/#!/b', 'standard')
  );
});

test('normalizeUrlForDedup strict mode preserves exact URL differences', () => {
  assert.notEqual(
    normalizeUrlForDedup('https://github.com/org/repo/#a', 'strict'),
    normalizeUrlForDedup('https://github.com/org/repo/#b', 'strict')
  );
  assert.notEqual(
    normalizeUrlForDedup('https://github.com/org/repo/', 'strict'),
    normalizeUrlForDedup('https://github.com/org/repo', 'strict')
  );
});

test('normalizeUrlForDedup loose mode strips tracking params and sorts remaining query params', () => {
  const a = normalizeUrlForDedup(
    'https://www.youtube.com/watch?v=abc123&si=track999&utm_source=twitter&t=42',
    'loose'
  );
  const b = normalizeUrlForDedup(
    'https://www.youtube.com/watch?t=42&v=abc123&fbclid=xyz',
    'loose'
  );
  assert.equal(a, b);
  assert.equal(a, 'https://www.youtube.com/watch?t=42&v=abc123');
});

test('extractSiteKey groups subdomains under rootDomain and respects multi-part TLDs and shared hosts', () => {
  assert.equal(extractSiteKey('https://github.com/a/b', 'rootDomain'), 'github.com');
  assert.equal(extractSiteKey('https://gist.github.com/user/123', 'rootDomain'), 'github.com');
  assert.equal(extractSiteKey('https://docs.github.com/en/actions', 'rootDomain'), 'github.com');
  assert.equal(extractSiteKey('https://news.example.com.tw/article', 'rootDomain'), 'example.com.tw');
  assert.equal(extractSiteKey('https://www.shop.co.jp/items', 'rootDomain'), 'shop.co.jp');
  assert.equal(extractSiteKey('https://alice.github.io/blog', 'rootDomain'), 'github.io');
  assert.equal(extractSiteKey('https://bob.github.io/docs', 'rootDomain'), 'github.io');
  assert.equal(extractSiteKey('https://app-a.vercel.app/home', 'rootDomain'), 'app-a.vercel.app');
  assert.equal(extractSiteKey('https://app-b.vercel.app/home', 'rootDomain'), 'app-b.vercel.app');
  assert.equal(extractSiteKey('http://localhost:3000/app', 'rootDomain'), 'localhost');
  assert.equal(extractSiteKey('http://127.0.0.1:8080/api', 'rootDomain'), '127.0.0.1');
  assert.equal(extractSiteKey('edge://settings/profiles', 'rootDomain'), null);
  assert.equal(extractSiteKey('file:///C:/notes/index.html', 'rootDomain'), null);
});

test('extractSiteKey hostname mode keeps subdomains and strips www prefix only', () => {
  assert.equal(extractSiteKey('https://www.github.com/org/repo', 'hostname'), 'github.com');
  assert.equal(extractSiteKey('https://docs.google.com/document/d/1', 'hostname'), 'docs.google.com');
  assert.equal(extractSiteKey('https://mail.google.com/mail/u/0', 'hostname'), 'mail.google.com');
});

test('isSystemUrl identifies Edge and browser internal schemes', () => {
  assert.equal(isSystemUrl('edge://newtab/'), true);
  assert.equal(isSystemUrl('chrome-extension://abcdef/sidepanel.html'), true);
  assert.equal(isSystemUrl('about:blank'), true);
  assert.equal(isSystemUrl('https://github.com'), false);
});

test('getPrimarySiteLabel and pickDeterministicColor are stable', () => {
  assert.equal(getPrimarySiteLabel('github.com'), 'github');
  assert.equal(getPrimarySiteLabel('example.com.tw'), 'example');
  const color1 = pickDeterministicColor('github.com');
  const color2 = pickDeterministicColor('github.com');
  assert.equal(color1, color2);
  assert.ok(GROUP_COLORS.includes(color1));
});

test('compareByStroke and compareTabsByStroke follow Traditional Chinese stroke order with empty labels last', () => {
  const names = ['臉書', '三頁', '一頁', '', '中文', '台灣', 'github.com', 'apple.com', '10個', '2個'];
  const sorted = [...names].sort(compareByStroke);
  assert.deepEqual(sorted, [
    '2個',
    '10個',
    '一頁',
    '三頁',
    '中文',
    '台灣',
    '臉書',
    'apple.com',
    'github.com',
    '',
  ]);

  const tabs = [
    { id: 1, title: '臉書首頁', url: 'https://facebook.com' },
    { id: 2, title: '一覽表', url: 'https://example.com/1' },
    { id: 3, title: '中文文件', url: 'https://example.com/zh' },
  ];
  assert.deepEqual(
    [...tabs].sort(compareTabsByStroke).map((t) => t.id),
    [2, 3, 1]
  );
});
