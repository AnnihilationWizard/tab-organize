import assert from 'node:assert/strict';
import test from 'node:test';
import { STORAGE_KEYS } from '../core/defaults.js';
import {
  executePlan,
  restoreClosedTabsFromSnapshot,
  undoGroupChangesFromSnapshot,
} from '../core/executor.js';
import { buildPlan } from '../core/planner.js';

function createMockChrome({ windows, groups = [] }) {
  const store = {};
  const calls = [];
  let nextGroupId = 500;
  let nextTabId = 900;

  // Maintain ordered per-window tab strips that accurately reflect Chrome/Edge index shifts
  const windowTabs = new Map();
  for (const win of windows) {
    windowTabs.set(
      win.id,
      [...win.tabs].sort((a, b) => a.index - b.index).map((t, idx) => ({ ...t, index: idx }))
    );
  }
  const groupsMap = new Map(groups.map((g) => [g.id, { ...g }]));

  function reindex(windowId) {
    const strip = windowTabs.get(windowId) || [];
    strip.forEach((tab, idx) => {
      tab.index = idx;
    });
  }

  function findTab(tabId) {
    for (const strip of windowTabs.values()) {
      const found = strip.find((t) => t.id === tabId);
      if (found) return found;
    }
    return null;
  }

  function allTabs() {
    const list = [];
    for (const strip of windowTabs.values()) {
      list.push(...strip);
    }
    return list;
  }

  function pruneEmptyGroups() {
    const usedIds = new Set(allTabs().filter((t) => t.groupId >= 0).map((t) => t.groupId));
    for (const groupId of [...groupsMap.keys()]) {
      if (!usedIds.has(groupId)) {
        groupsMap.delete(groupId);
      }
    }
  }

  const api = {
    calls,
    store,
    windowTabs,
    groupsMap,
    windows: {
      async getCurrent() {
        return { ...windows[0], tabs: [...(windowTabs.get(windows[0].id) || [])] };
      },
      async getAll() {
        return windows.map((w) => ({ ...w, tabs: [...(windowTabs.get(w.id) || [])] }));
      },
    },
    tabs: {
      async query(filter = {}) {
        return allTabs().filter((tab) => {
          if (filter.windowId !== undefined && tab.windowId !== filter.windowId) return false;
          if (filter.groupId !== undefined && tab.groupId !== filter.groupId) return false;
          return true;
        });
      },
      async remove(ids) {
        const idList = Array.isArray(ids) ? ids : [ids];
        calls.push({ fn: 'tabs.remove', ids: idList });
        for (const id of idList) {
          if (!findTab(id)) {
            throw new Error(`No tab with id: ${id}`);
          }
        }
        for (const id of idList) {
          const tab = findTab(id);
          const strip = windowTabs.get(tab.windowId);
          const pos = strip.findIndex((t) => t.id === id);
          if (pos !== -1) strip.splice(pos, 1);
          reindex(tab.windowId);
        }
        pruneEmptyGroups();
      },
      async group({ tabIds, groupId, createProperties }) {
        calls.push({ fn: 'tabs.group', tabIds, groupId, createProperties });
        const firstTab = findTab(tabIds[0]);
        if (!firstTab) throw new Error(`Missing tab ${tabIds[0]}`);
        const windowId = createProperties?.windowId ?? firstTab.windowId;
        const targetId = groupId ?? nextGroupId++;
        const strip = windowTabs.get(windowId);

        if (!groupsMap.has(targetId)) {
          groupsMap.set(targetId, {
            id: targetId,
            windowId,
            title: '',
            color: 'grey',
            collapsed: false,
          });
        }

        // Validate and collect tabs
        const movingTabs = [];
        for (const id of tabIds) {
          const tab = findTab(id);
          if (!tab) throw new Error(`Missing tab ${id}`);
          if (tab.pinned) throw new Error(`Cannot group pinned tab ${id}`);
          movingTabs.push(tab);
        }

        // Determine contiguous anchor (end of existing group if merging, else first moving tab's index)
        const existingInGroup = strip.filter((t) => t.groupId === targetId && !tabIds.includes(t.id));
        const movingSet = new Set(tabIds);
        const remaining = strip.filter((t) => !movingSet.has(t.id));

        let insertAt;
        if (existingInGroup.length > 0) {
          const lastExisting = existingInGroup[existingInGroup.length - 1];
          insertAt = remaining.findIndex((t) => t.id === lastExisting.id) + 1;
        } else {
          const pinnedCount = remaining.filter((t) => t.pinned).length;
          insertAt = Math.max(pinnedCount, Math.min(firstTab.index, remaining.length));
        }

        for (const tab of movingTabs) {
          tab.groupId = targetId;
        }
        remaining.splice(insertAt, 0, ...movingTabs);
        windowTabs.set(windowId, remaining);
        reindex(windowId);
        pruneEmptyGroups();
        return targetId;
      },
      async ungroup(tabIds) {
        calls.push({ fn: 'tabs.ungroup', tabIds });
        for (const id of tabIds) {
          const tab = findTab(id);
          if (tab) tab.groupId = -1;
        }
        pruneEmptyGroups();
      },
      async move(tabIds, { index }) {
        const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
        calls.push({ fn: 'tabs.move', tabIds: ids, index });
        const first = findTab(ids[0]);
        if (!first) return;
        const windowId = first.windowId;
        const strip = windowTabs.get(windowId);
        const pinnedCount = strip.filter((t) => t.pinned).length;
        const idSet = new Set(ids);
        const moving = ids.map((id) => findTab(id)).filter(Boolean);
        const remaining = strip.filter((t) => !idSet.has(t.id));
        let targetIdx = index === -1 ? remaining.length : Math.min(index, remaining.length);
        if (!moving[0].pinned && targetIdx < pinnedCount) {
          throw new Error(`Cannot move unpinned tab into pinned index ${targetIdx}`);
        }
        remaining.splice(targetIdx, 0, ...moving);
        windowTabs.set(windowId, remaining);
        reindex(windowId);
      },
      async create({ windowId, url, active }) {
        const id = nextTabId++;
        const strip = windowTabs.get(windowId);
        const tab = { id, windowId, url, active, index: strip.length, pinned: false, groupId: -1 };
        strip.push(tab);
        reindex(windowId);
        calls.push({ fn: 'tabs.create', windowId, url, active });
        return tab;
      },
    },
    tabGroups: {
      async query(filter = {}) {
        return [...groupsMap.values()].filter((g) => {
          if (filter.windowId !== undefined && g.windowId !== filter.windowId) return false;
          return true;
        });
      },
      async get(id) {
        if (!groupsMap.has(id)) throw new Error(`No group ${id}`);
        return groupsMap.get(id);
      },
      async update(id, props) {
        calls.push({ fn: 'tabGroups.update', id, props });
        const existing = groupsMap.get(id);
        if (!existing) throw new Error(`No group ${id}`);
        Object.assign(existing, props);
        return existing;
      },
      async move(groupId, { index }) {
        calls.push({ fn: 'tabGroups.move', groupId, index });
        const group = groupsMap.get(groupId);
        if (!group) throw new Error(`No group ${groupId}`);
        const strip = windowTabs.get(group.windowId);
        const pinnedCount = strip.filter((t) => t.pinned).length;
        if (index !== -1 && index < pinnedCount) {
          throw new Error(`Cannot move tab group into pinned area (${index} < ${pinnedCount})`);
        }
        const groupTabs = strip.filter((t) => t.groupId === groupId);
        const remaining = strip.filter((t) => t.groupId !== groupId);
        const targetIdx = index === -1 ? remaining.length : Math.min(index, remaining.length);
        remaining.splice(targetIdx, 0, ...groupTabs);
        windowTabs.set(group.windowId, remaining);
        reindex(group.windowId);
        return group;
      },
    },
    storage: {
      local: {
        async get(key) {
          if (typeof key === 'string') {
            return { [key]: store[key] };
          }
          return { ...store };
        },
        async set(obj) {
          Object.assign(store, obj);
        },
        async remove(key) {
          delete store[key];
        },
      },
    },
  };

  return api;
}

test('executePlan renames old groups, sorts groups & tabs by stroke order, moves ungrouped tabs below last group, and supports full undo', async () => {
  const windows = [
    {
      id: 1,
      focused: true,
      tabs: [
        { id: 1, windowId: 1, index: 0, title: '釘選信箱', url: 'https://mail.example.com', pinned: true, active: false, groupId: -1 },
        { id: 2, windowId: 1, index: 1, title: '臉書單頁', url: 'https://solo-fb.org', pinned: false, active: false, groupId: -1 },
        // Old manually created group "以前分的" containing mozilla.org tabs (currently collapsed!)
        { id: 3, windowId: 1, index: 2, title: '台灣文件', url: 'https://developer.mozilla.org/tw', pinned: false, active: false, groupId: 40 },
        { id: 4, windowId: 1, index: 3, title: '一覽說明', url: 'https://developer.mozilla.org/intro', pinned: false, active: false, groupId: 40 },
        // Interleaved system tab
        { id: 5, windowId: 1, index: 4, title: 'Edge 設定', url: 'edge://settings', pinned: false, active: false, groupId: -1 },
        // Ungrouped github.com tabs (with duplicate) -> creates github.com group
        { id: 6, windowId: 1, index: 5, title: '中文 Repo', url: 'https://github.com/org/zh', pinned: false, active: false, groupId: -1 },
        { id: 7, windowId: 1, index: 6, title: '中文 Repo 複本', url: 'https://github.com/org/zh#readme', pinned: false, active: false, groupId: -1 },
        { id: 8, windowId: 1, index: 7, title: '一號 Repo', url: 'https://github.com/org/one', pinned: false, active: true, groupId: -1 },
        // Interleaved ungrouped tab
        { id: 9, windowId: 1, index: 8, title: '一號孤頁', url: 'https://solo-one.org', pinned: false, active: false, groupId: -1 },
        // Old manually created group "蘋果" containing 2 apple.com tabs (should rename to apple.com and sort first among Latin domains!)
        { id: 10, windowId: 1, index: 9, title: '蘋果產品', url: 'https://www.apple.com/tw', pinned: false, active: false, groupId: 50 },
        { id: 11, windowId: 1, index: 10, title: '一覽蘋果', url: 'https://www.apple.com/tw/mac', pinned: false, active: false, groupId: 50 },
      ],
    },
  ];
  const groups = [
    { id: 40, windowId: 1, title: '以前分的', color: 'green', collapsed: true },
    { id: 50, windowId: 1, title: '蘋果', color: 'grey', collapsed: false },
  ];
  const mock = createMockChrome({ windows, groups });

  const plan = buildPlan({
    windows,
    groups,
    currentWindowId: 1,
    options: {
      renameExistingGroups: true,
      sortByStroke: true,
      moveUngroupedToEnd: true,
      collapseInactiveGroups: true,
    },
  });

  const res = await executePlan(plan, mock);
  assert.equal(res.closedCount, 1);
  assert.equal(res.createdGroupsCount, 1);
  assert.equal(res.renamedGroupsCount, 2);
  assert.equal(res.reorderedWindowsCount, 1);
  assert.equal(res.errors.length, 0);

  // Check renamed titles
  assert.equal(mock.groupsMap.get(40).title, 'mozilla.org');
  assert.equal(mock.groupsMap.get(50).title, 'apple.com');

  const finalStrip = mock.windowTabs.get(1);
  // 1. Pinned tab stays at index 0
  assert.equal(finalStrip[0].id, 1);
  assert.equal(finalStrip[0].pinned, true);

  // 2. All groups come contiguously immediately after pinned tabs, ordered by stroke order:
  // apple.com (group 50) -> github.com (createdGroupId) -> mozilla.org (group 40)
  const createdGroupId = res.createdGroupIds[0];
  const groupedTabs = finalStrip.slice(1, 7);
  assert.deepEqual(
    groupedTabs.map((t) => mock.groupsMap.get(t.groupId).title),
    ['apple.com', 'apple.com', 'github.com', 'github.com', 'mozilla.org', 'mozilla.org']
  );

  // 3. Tabs INSIDE each group are sorted by Traditional Chinese stroke order:
  // apple.com: '一覽蘋果' (id 11) before '蘋果產品' (id 10)
  // github.com: '一號 Repo' (id 8) before '中文 Repo' (id 6)
  // mozilla.org: '一覽說明' (id 4) before '台灣文件' (id 3)
  assert.deepEqual(
    groupedTabs.map((t) => t.id),
    [11, 10, 8, 6, 4, 3]
  );

  // 4. ALL ungrouped tabs sit strictly AFTER the last group (indices 7..9), ZERO interleaving,
  // and sorted by stroke order: '一號孤頁' (id 9) -> '臉書單頁' (id 2) -> 'Edge 設定' (id 5)
  const ungroupedTail = finalStrip.slice(7);
  assert.equal(ungroupedTail.every((t) => t.groupId === -1), true);
  assert.deepEqual(
    ungroupedTail.map((t) => t.id),
    [9, 2, 5]
  );

  // 5. Active group (github.com contains active tab 8) stays expanded; inactive groups collapsed
  assert.equal(mock.groupsMap.get(createdGroupId).collapsed, false);
  assert.equal(mock.groupsMap.get(40).collapsed, true);
  assert.equal(mock.groupsMap.get(50).collapsed, true);

  // 6. Undo closed tabs & undo group changes (ungroup newly created + restore renamed old titles!)
  const restoreRes = await restoreClosedTabsFromSnapshot(mock);
  assert.equal(restoreRes.restoredCount, 1);

  const undoGroupRes = await undoGroupChangesFromSnapshot(mock);
  assert.equal(undoGroupRes.ungroupedGroupsCount, 1);
  assert.equal(undoGroupRes.restoredTitlesCount, 2);
  assert.equal(mock.groupsMap.get(40).title, '以前分的');
  assert.equal(mock.groupsMap.get(50).title, '蘋果');
  assert.equal(mock.store[STORAGE_KEYS.LAST_SNAPSHOT], undefined);
});

test('executePlan runs layout reorder even when there are 0 duplicates and 0 new groups', async () => {
  const windows = [
    {
      id: 1,
      focused: true,
      tabs: [
        { id: 1, windowId: 1, index: 0, title: '穿插A', url: 'https://solo1.org', pinned: false, active: false, groupId: -1 },
        { id: 2, windowId: 1, index: 1, title: '分頁1', url: 'https://z.com/1', pinned: false, active: false, groupId: 10 },
        { id: 5, windowId: 1, index: 2, title: '分頁2', url: 'https://z.com/2', pinned: false, active: false, groupId: 10 },
        { id: 3, windowId: 1, index: 3, title: '穿插B', url: 'https://solo2.org', pinned: false, active: false, groupId: -1 },
        { id: 4, windowId: 1, index: 4, title: '分頁1', url: 'https://a.com/1', pinned: false, active: true, groupId: 20 },
        { id: 6, windowId: 1, index: 5, title: '分頁2', url: 'https://a.com/2', pinned: false, active: false, groupId: 20 },
      ],
    },
  ];
  const groups = [
    { id: 10, windowId: 1, title: 'z.com', color: 'blue', collapsed: false },
    { id: 20, windowId: 1, title: 'a.com', color: 'green', collapsed: false },
  ];
  const mock = createMockChrome({ windows, groups });

  const plan = buildPlan({ windows, groups, currentWindowId: 1 });
  assert.equal(plan.duplicates.length, 0);
  assert.equal(plan.groupActions.length, 0);
  assert.equal(plan.ungroupActions.length, 0);
  assert.equal(plan.layout.needsLayoutAction, true);

  const res = await executePlan(plan, mock);
  assert.equal(res.reorderedWindowsCount, 1);
  assert.equal(res.errors.length, 0);

  const finalStrip = mock.windowTabs.get(1);
  // Groups first in stroke order (a.com -> z.com), then ungrouped tabs at the bottom
  assert.deepEqual(
    finalStrip.map((t) => t.id),
    [4, 6, 2, 5, 1, 3]
  );
});

test('executePlan cleans up mixed single-site group by moving stray tabs to ungrouped bottom and regrouping matching sites', async () => {
  const windows = [
    {
      id: 1,
      focused: true,
      tabs: [
        { id: 1, windowId: 1, index: 0, title: '自由頁面', url: 'https://beta.test/', pinned: false, active: false, groupId: 10 },
        { id: 2, windowId: 1, index: 1, title: '鳥類筆記', url: 'https://app.alpha.test/', pinned: false, active: false, groupId: 10 },
        { id: 3, windowId: 1, index: 2, title: '暖暖教學', url: 'https://a.shared.example.org/', pinned: false, active: false, groupId: 10 },
        { id: 4, windowId: 1, index: 3, title: 'ZeroDemo', url: 'https://gamma.test/', pinned: false, active: false, groupId: 10 },
        { id: 5, windowId: 1, index: 4, title: '高階指南', url: 'https://b.shared.example.org/', pinned: false, active: true, groupId: -1 },
      ],
    },
  ];
  const groups = [{ id: 10, windowId: 1, title: 'alpha.test', color: 'blue', collapsed: false }];
  const mock = createMockChrome({ windows, groups });

  const plan = buildPlan({ windows, groups, currentWindowId: 1 });
  const res = await executePlan(plan, mock);

  assert.equal(res.errors.length, 0);
  assert.equal(res.ungroupedTabsCount, 3);
  // Only ONE pure group survives: example.org (tabs 3 & 5)
  assert.equal(mock.groupsMap.size, 1);
  const onlyGroup = [...mock.groupsMap.values()][0];
  assert.equal(onlyGroup.title, 'example.org');

  const finalStrip = mock.windowTabs.get(1);
  // First 2 tabs are example.org group; last 3 tabs are ungrouped and sorted by stroke order!
  assert.equal(finalStrip[0].groupId, onlyGroup.id);
  assert.equal(finalStrip[1].groupId, onlyGroup.id);
  assert.equal(finalStrip.slice(2).every((t) => t.groupId === -1), true);
  assert.deepEqual(
    finalStrip.slice(2).map((t) => t.id),
    [1, 2, 4]
  );
});

test('executePlan merges two existing github.com groups into a single sorted github.com group', async () => {
  const windows = [
    {
      id: 1,
      focused: true,
      tabs: [
        { id: 1, windowId: 1, index: 0, title: '中文 Repo', url: 'https://github.com/org/zh', pinned: false, active: false, groupId: 10 },
        { id: 2, windowId: 1, index: 1, title: '臉書 Repo', url: 'https://github.com/org/fb', pinned: false, active: false, groupId: 10 },
        { id: 3, windowId: 1, index: 2, title: '一號 Repo', url: 'https://github.com/org/one', pinned: false, active: true, groupId: 20 },
        { id: 4, windowId: 1, index: 3, title: '二號 Repo', url: 'https://gist.github.com/org/two', pinned: false, active: false, groupId: 20 },
      ],
    },
  ];
  const groups = [
    { id: 10, windowId: 1, title: 'github.com', color: 'purple', collapsed: true },
    { id: 20, windowId: 1, title: 'github.com', color: 'blue', collapsed: false },
  ];
  const mock = createMockChrome({ windows, groups });

  const plan = buildPlan({ windows, groups, currentWindowId: 1 });
  const res = await executePlan(plan, mock);

  assert.equal(res.errors.length, 0);
  assert.equal(res.mergedGroupsCount, 1);

  // Only ONE github.com group remains in the window!
  assert.equal(mock.groupsMap.size, 1);
  const remainingGroup = [...mock.groupsMap.values()][0];
  assert.equal(remainingGroup.id, 20);
  assert.equal(remainingGroup.title, 'github.com');
  assert.equal(remainingGroup.collapsed, false);

  // All 4 tabs are inside that single group and sorted by stroke order: 一號 -> 二號 -> 中文 -> 臉書
  const finalStrip = mock.windowTabs.get(1);
  assert.equal(finalStrip.every((t) => t.groupId === 20), true);
  assert.deepEqual(
    finalStrip.map((t) => t.id),
    [3, 4, 1, 2]
  );
});

test('executePlan falls back to per-tab remove when a duplicate was already closed externally', async () => {
  const windows = [
    {
      id: 1,
      focused: true,
      tabs: [
        { id: 1, windowId: 1, index: 0, title: 'Keep', url: 'https://example.com', pinned: false, active: true, groupId: -1 },
        { id: 2, windowId: 1, index: 1, title: 'Dup 1', url: 'https://example.com', pinned: false, active: false, groupId: -1 },
        { id: 3, windowId: 1, index: 2, title: 'Dup 2', url: 'https://example.com', pinned: false, active: false, groupId: -1 },
      ],
    },
  ];
  const mock = createMockChrome({ windows });
  const plan = buildPlan({ windows, groups: [], currentWindowId: 1 });

  // Simulate user manually closing tab 2 before hitting Execute
  mock.windowTabs.get(1).splice(1, 1);

  const res = await executePlan(plan, mock);
  assert.equal(res.closedCount, 1);
  assert.equal(res.errors.length, 1);
  assert.equal(mock.windowTabs.get(1).some((t) => t.id === 3), false);
  assert.equal(mock.store[STORAGE_KEYS.LAST_SNAPSHOT].closedTabs.length, 1);
  assert.equal(mock.store[STORAGE_KEYS.LAST_SNAPSHOT].closedTabs[0].title, 'Dup 2');
});
