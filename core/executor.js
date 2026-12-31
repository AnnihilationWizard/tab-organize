import { STORAGE_KEYS } from './defaults.js';
import { compareByStroke, compareTabsByStroke, getTabUrl } from './normalize.js';

function hasGroup(tab) {
  return typeof tab?.groupId === 'number' && tab.groupId >= 0;
}

export async function loadBrowserState(scope = 'currentWindow', api = chrome) {
  const currentWindow = await api.windows.getCurrent({ populate: true });
  let windows;
  let groups;

  if (scope === 'allWindows') {
    const allWindows = await api.windows.getAll({ populate: true, windowTypes: ['normal'] });
    windows = allWindows;
    groups = await api.tabGroups.query({});
  } else {
    windows = [currentWindow];
    groups = await api.tabGroups.query({ windowId: currentWindow.id });
  }

  return {
    currentWindowId: currentWindow.id,
    windows,
    groups,
  };
}

export function buildExportSnapshot({ windows = [], groups = [] }) {
  const groupById = new Map(groups.map((group) => [group.id, group]));
  return {
    exportedAt: new Date().toISOString(),
    windows: windows.map((win) => ({
      id: win.id,
      focused: Boolean(win.focused),
      tabCount: Array.isArray(win.tabs) ? win.tabs.length : 0,
      tabs: (win.tabs || []).map((tab) => {
        const group = hasGroup(tab) ? groupById.get(tab.groupId) : null;
        return {
          id: tab.id,
          index: tab.index,
          title: tab.title || '',
          url: getTabUrl(tab),
          pinned: Boolean(tab.pinned),
          active: Boolean(tab.active),
          group: group ? { id: group.id, title: group.title || '', color: group.color } : null,
        };
      }),
    })),
  };
}

async function sortContiguousTabsLeftward(currentTabs, startIndex, api) {
  if (currentTabs.length < 2) return false;
  const sorted = [...currentTabs].sort(compareTabsByStroke);
  const curIds = currentTabs.map((tab) => tab.id);
  let moved = false;

  for (let j = 0; j < sorted.length; j += 1) {
    const targetId = sorted[j].id;
    const pos = curIds.indexOf(targetId);
    if (pos !== j && pos !== -1) {
      await api.tabs.move(targetId, { index: startIndex + j });
      curIds.splice(pos, 1);
      curIds.splice(j, 0, targetId);
      moved = true;
    }
  }
  return moved;
}

async function reorderWindowLayout(windowId, options, api, errors) {
  const shouldSort = Boolean(options?.sortByStroke);
  const shouldMoveUngrouped = Boolean(options?.moveUngroupedToEnd || options?.sortByStroke);
  if (!shouldSort && !shouldMoveUngrouped) {
    return false;
  }

  let didMove = false;
  const initialTabs = (await api.tabs.query({ windowId })).sort((a, b) => a.index - b.index);
  const pinnedCount = initialTabs.filter((tab) => tab.pinned).length;
  const liveGroups = await api.tabGroups.query({ windowId });

  const tabsByGroup = new Map();
  for (const tab of initialTabs) {
    if (tab.pinned || !hasGroup(tab)) continue;
    if (!tabsByGroup.has(tab.groupId)) {
      tabsByGroup.set(tab.groupId, []);
    }
    tabsByGroup.get(tab.groupId).push(tab);
  }

  const activeGroups = liveGroups
    .filter((group) => (tabsByGroup.get(group.id)?.length || 0) > 0)
    .map((group) => ({
      group,
      firstIndex: tabsByGroup.get(group.id)[0].index,
    }));

  const orderedGroups = shouldSort
    ? [...activeGroups].sort((a, b) => {
        const cmp = compareByStroke(a.group.title || '', b.group.title || '');
        if (cmp !== 0) return cmp;
        if (a.firstIndex !== b.firstIndex) return a.firstIndex - b.firstIndex;
        return a.group.id - b.group.id;
      })
    : [...activeGroups].sort((a, b) => a.firstIndex - b.firstIndex);

  // Place all groups contiguously right after pinned tabs in desired order,
  // guaranteeing ungrouped tabs are pushed behind the last group without interleaving.
  let cursor = pinnedCount;
  for (const { group } of orderedGroups) {
    let groupTabs = (await api.tabs.query({ windowId, groupId: group.id })).sort(
      (a, b) => a.index - b.index
    );
    if (groupTabs.length === 0) continue;

    const currentStart = groupTabs[0].index;
    if (shouldMoveUngrouped && currentStart !== cursor) {
      try {
        await api.tabGroups.move(group.id, { index: cursor });
        didMove = true;
        groupTabs = (await api.tabs.query({ windowId, groupId: group.id })).sort(
          (a, b) => a.index - b.index
        );
      } catch (moveError) {
        errors.push(`移動群組「${group.title || '未命名'}」失敗：${moveError?.message || String(moveError)}`);
      }
    }

    const groupStart = groupTabs[0]?.index ?? cursor;
    if (shouldSort && groupTabs.length > 1) {
      try {
        const sortedMoved = await sortContiguousTabsLeftward(groupTabs, groupStart, api);
        if (sortedMoved) {
          didMove = true;
          if (group.collapsed && !groupTabs.some((tab) => Boolean(tab.active))) {
            await api.tabGroups.update(group.id, { collapsed: true });
          }
        }
      } catch (sortError) {
        errors.push(`排序群組「${group.title || '未命名'}」內分頁失敗：${sortError?.message || String(sortError)}`);
      }
    }

    cursor = groupStart + groupTabs.length;
  }

  // Verify no ungrouped non-pinned tabs remain interleaved before the last group, then sort them
  let afterTabs = (await api.tabs.query({ windowId })).sort((a, b) => a.index - b.index);
  let lastGroupedIndex = pinnedCount - 1;
  for (const tab of afterTabs) {
    if (!tab.pinned && hasGroup(tab) && tab.index > lastGroupedIndex) {
      lastGroupedIndex = tab.index;
    }
  }

  let ungroupedTabs = afterTabs.filter((tab) => !tab.pinned && !hasGroup(tab));

  if (shouldMoveUngrouped) {
    const interleaved = ungroupedTabs.filter((tab) => tab.index <= lastGroupedIndex);
    for (const tab of interleaved) {
      try {
        await api.tabs.move(tab.id, { index: -1 });
        didMove = true;
      } catch (moveError) {
        errors.push(`移動未分組分頁「${tab.title || getTabUrl(tab)}」失敗：${moveError?.message || String(moveError)}`);
      }
    }
    if (interleaved.length > 0) {
      afterTabs = (await api.tabs.query({ windowId })).sort((a, b) => a.index - b.index);
      lastGroupedIndex = pinnedCount - 1;
      for (const tab of afterTabs) {
        if (!tab.pinned && hasGroup(tab) && tab.index > lastGroupedIndex) {
          lastGroupedIndex = tab.index;
        }
      }
      ungroupedTabs = afterTabs.filter((tab) => !tab.pinned && !hasGroup(tab));
    }
  }

  if (shouldSort && ungroupedTabs.length > 1) {
    const ungroupedStart = lastGroupedIndex + 1;
    const contiguousTail = ungroupedTabs.every((tab, idx) => tab.index === ungroupedStart + idx);
    if (contiguousTail) {
      try {
        const sortedMoved = await sortContiguousTabsLeftward(ungroupedTabs, ungroupedStart, api);
        if (sortedMoved) didMove = true;
      } catch (sortError) {
        errors.push(`排序未分組分頁失敗：${sortError?.message || String(sortError)}`);
      }
    }
  }

  return didMove;
}

export async function executePlan(plan, api = chrome) {
  const selectedDuplicates = (plan.duplicates || []).filter((item) => item.selected);
  const selectedGroups = (plan.groupActions || []).filter((item) => item.selected);
  const ungroupTabIds = Array.isArray(plan.ungroupActions)
    ? plan.ungroupActions.filter((item) => item.selected).map((item) => item.tabId)
    : Array.isArray(plan.ungroupTabIds)
      ? plan.ungroupTabIds
      : [];
  const needsLayout = Boolean(plan.layout?.needsLayoutAction);

  const result = {
    closedCount: 0,
    createdGroupsCount: 0,
    mergedGroupsCount: 0,
    renamedGroupsCount: 0,
    groupedTabsCount: 0,
    ungroupedTabsCount: 0,
    reorderedWindowsCount: 0,
    createdGroupIds: [],
    errors: [],
  };

  if (
    selectedDuplicates.length === 0 &&
    selectedGroups.length === 0 &&
    ungroupTabIds.length === 0 &&
    !needsLayout
  ) {
    return result;
  }

  const snapshot = {
    createdAt: new Date().toISOString(),
    closedTabs: selectedDuplicates.map((item) => ({
      url: item.url,
      title: item.title,
      windowId: item.windowId,
      groupTitle: item.groupTitle || '',
    })),
    createdGroupIds: [],
    renamedGroups: [],
  };

  // Phase 1: Close selected duplicate tabs
  if (selectedDuplicates.length > 0) {
    const idsToClose = selectedDuplicates.map((item) => item.tabId);
    try {
      await api.tabs.remove(idsToClose);
      result.closedCount = idsToClose.length;
    } catch (batchError) {
      const closedUrls = [];
      for (const item of selectedDuplicates) {
        try {
          await api.tabs.remove(item.tabId);
          result.closedCount += 1;
          closedUrls.push({
            url: item.url,
            title: item.title,
            windowId: item.windowId,
            groupTitle: item.groupTitle || '',
          });
        } catch (singleError) {
          result.errors.push(`無法關閉分頁「${item.title}」：${singleError?.message || String(singleError)}`);
        }
      }
      snapshot.closedTabs = closedUrls;
      if (closedUrls.length === 0 && result.errors.length === 0) {
        result.errors.push(`批次關閉失敗：${batchError?.message || String(batchError)}`);
      }
    }
  }

  // Phase 2: Ungroup stray tabs (if regroupAll produced any) & create / merge / rename groups
  const groupsToCollapse = new Set();

  if (ungroupTabIds.length > 0) {
    const liveTabs = await api.tabs.query({});
    const liveMap = new Map(liveTabs.map((t) => [t.id, t]));
    const validUngroupIds = ungroupTabIds.filter((id) => {
      const tab = liveMap.get(id);
      return tab && !tab.pinned && hasGroup(tab);
    });
    if (validUngroupIds.length > 0) {
      try {
        await api.tabs.ungroup(validUngroupIds);
        result.ungroupedTabsCount = validUngroupIds.length;
      } catch (ungroupError) {
        result.errors.push(`移出單頁群組分頁失敗：${ungroupError?.message || String(ungroupError)}`);
      }
    }
  }

  if (selectedGroups.length > 0) {
    const liveTabs = await api.tabs.query({});
    const liveTabMap = new Map(liveTabs.map((tab) => [tab.id, tab]));

    for (const action of selectedGroups) {
      try {
        if (action.mode === 'rename' && typeof action.targetGroupId === 'number') {
          let existing = null;
          try {
            existing = await api.tabGroups.get(action.targetGroupId);
          } catch {
            existing = null;
          }
          if (!existing || existing.windowId !== action.windowId) {
            continue;
          }

          if ((existing.title || '').trim() !== action.title) {
            snapshot.renamedGroups.push({
              groupId: action.targetGroupId,
              previousTitle: existing.title || '',
            });
            await api.tabGroups.update(action.targetGroupId, { title: action.title });
            result.renamedGroupsCount += 1;
          }
          if (action.shouldCollapse) {
            groupsToCollapse.add(action.targetGroupId);
          }
          continue;
        }

        const validTabIds = (action.tabs || [])
          .map((tab) => tab.tabId)
          .filter((tabId) => {
            const live = liveTabMap.get(tabId);
            return live && !live.pinned && live.windowId === action.windowId;
          });

        if (validTabIds.length === 0) {
          continue;
        }

        let finalGroupId = null;
        let merged = false;

        if (action.mode === 'merge' && typeof action.targetGroupId === 'number') {
          let existing = null;
          try {
            existing = await api.tabGroups.get(action.targetGroupId);
          } catch {
            existing = null;
          }

          if (existing && existing.windowId === action.windowId) {
            finalGroupId = await api.tabs.group({
              groupId: action.targetGroupId,
              tabIds: validTabIds,
            });
            merged = true;
            result.mergedGroupsCount += 1;

            if (action.willRename && (existing.title || '').trim() !== action.title) {
              snapshot.renamedGroups.push({
                groupId: finalGroupId,
                previousTitle: existing.title || '',
              });
              await api.tabGroups.update(finalGroupId, { title: action.title });
              result.renamedGroupsCount += 1;
            }
          }
        }

        if (!merged) {
          finalGroupId = await api.tabs.group({
            tabIds: validTabIds,
            createProperties: { windowId: action.windowId },
          });
          await api.tabGroups.update(finalGroupId, {
            title: action.title,
            color: action.color,
          });
          result.createdGroupsCount += 1;
          result.createdGroupIds.push(finalGroupId);
          snapshot.createdGroupIds.push(finalGroupId);
        }

        result.groupedTabsCount += validTabIds.length;

        if (action.shouldCollapse && typeof finalGroupId === 'number') {
          groupsToCollapse.add(finalGroupId);
        }
      } catch (groupError) {
        result.errors.push(`建立或更新群組「${action.title}」失敗：${groupError?.message || String(groupError)}`);
      }
    }
  }

  // Phase 3: Sort groups and tabs by stroke order & move ungrouped tabs after the last group
  const targetWindowIds =
    Array.isArray(plan.windowIds) && plan.windowIds.length > 0
      ? plan.windowIds
      : typeof plan.currentWindowId === 'number'
        ? [plan.currentWindowId]
        : [];

  if (plan.options?.sortByStroke || plan.options?.moveUngroupedToEnd) {
    for (const windowId of targetWindowIds) {
      const moved = await reorderWindowLayout(windowId, plan.options, api, result.errors);
      if (moved) {
        result.reorderedWindowsCount += 1;
      }
    }
  }

  // Phase 4: Collapse inactive groups after layout sorting is complete
  for (const groupId of groupsToCollapse) {
    try {
      const groupTabs = await api.tabs.query({ groupId });
      if (groupTabs.length === 0) continue;
      if (groupTabs.some((tab) => Boolean(tab.active))) continue;
      await api.tabGroups.update(groupId, { collapsed: true });
    } catch (collapseError) {
      result.errors.push(`收合群組失敗：${collapseError?.message || String(collapseError)}`);
    }
  }

  if (
    snapshot.closedTabs.length > 0 ||
    snapshot.createdGroupIds.length > 0 ||
    snapshot.renamedGroups.length > 0
  ) {
    try {
      await api.storage.local.set({ [STORAGE_KEYS.LAST_SNAPSHOT]: snapshot });
    } catch (storageError) {
      result.errors.push(`寫入復原快照失敗：${storageError?.message || String(storageError)}`);
    }
  }

  return result;
}

export async function restoreClosedTabsFromSnapshot(api = chrome) {
  const stored = await api.storage.local.get(STORAGE_KEYS.LAST_SNAPSHOT);
  const snapshot = stored?.[STORAGE_KEYS.LAST_SNAPSHOT];
  if (!snapshot || !Array.isArray(snapshot.closedTabs) || snapshot.closedTabs.length === 0) {
    return { restoredCount: 0, errors: [] };
  }

  const allWindows = await api.windows.getAll({ windowTypes: ['normal'] });
  const existingWindowIds = new Set(allWindows.map((win) => win.id));
  const fallbackWindow = await api.windows.getCurrent();

  let restoredCount = 0;
  const errors = [];

  for (const item of snapshot.closedTabs) {
    if (!item?.url) continue;
    const targetWindowId = existingWindowIds.has(item.windowId) ? item.windowId : fallbackWindow.id;
    try {
      await api.tabs.create({
        windowId: targetWindowId,
        url: item.url,
        active: false,
      });
      restoredCount += 1;
    } catch (error) {
      errors.push(`無法還原「${item.title || item.url}」：${error?.message || String(error)}`);
    }
  }

  const nextSnapshot = {
    ...snapshot,
    closedTabs: [],
  };
  if (
    (nextSnapshot.createdGroupIds?.length || 0) > 0 ||
    (nextSnapshot.renamedGroups?.length || 0) > 0
  ) {
    await api.storage.local.set({ [STORAGE_KEYS.LAST_SNAPSHOT]: nextSnapshot });
  } else {
    await api.storage.local.remove(STORAGE_KEYS.LAST_SNAPSHOT);
  }

  return { restoredCount, errors };
}

export async function undoGroupChangesFromSnapshot(api = chrome) {
  const stored = await api.storage.local.get(STORAGE_KEYS.LAST_SNAPSHOT);
  const snapshot = stored?.[STORAGE_KEYS.LAST_SNAPSHOT];
  const createdGroupIds = Array.isArray(snapshot?.createdGroupIds) ? snapshot.createdGroupIds : [];
  const renamedGroups = Array.isArray(snapshot?.renamedGroups) ? snapshot.renamedGroups : [];

  if (createdGroupIds.length === 0 && renamedGroups.length === 0) {
    return { ungroupedTabsCount: 0, ungroupedGroupsCount: 0, restoredTitlesCount: 0, errors: [] };
  }

  let ungroupedTabsCount = 0;
  let ungroupedGroupsCount = 0;
  let restoredTitlesCount = 0;
  const errors = [];

  for (const groupId of createdGroupIds) {
    try {
      const tabs = await api.tabs.query({ groupId });
      if (tabs.length === 0) continue;
      await api.tabs.ungroup(tabs.map((t) => t.id));
      ungroupedTabsCount += tabs.length;
      ungroupedGroupsCount += 1;
    } catch (error) {
      errors.push(`無法解散群組 #${groupId}：${error?.message || String(error)}`);
    }
  }

  for (const entry of renamedGroups) {
    try {
      await api.tabGroups.update(entry.groupId, { title: entry.previousTitle });
      restoredTitlesCount += 1;
    } catch (error) {
      errors.push(`無法還原群組名稱 #${entry.groupId}：${error?.message || String(error)}`);
    }
  }

  const nextSnapshot = {
    ...snapshot,
    createdGroupIds: [],
    renamedGroups: [],
  };
  if ((nextSnapshot.closedTabs?.length || 0) > 0) {
    await api.storage.local.set({ [STORAGE_KEYS.LAST_SNAPSHOT]: nextSnapshot });
  } else {
    await api.storage.local.remove(STORAGE_KEYS.LAST_SNAPSHOT);
  }

  return { ungroupedTabsCount, ungroupedGroupsCount, restoredTitlesCount, errors };
}

export const ungroupCreatedGroupsFromSnapshot = undoGroupChangesFromSnapshot;
