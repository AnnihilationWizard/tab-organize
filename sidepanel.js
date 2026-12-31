import {
  DEFAULT_OPTIONS,
  GROUP_COLOR_HEX,
  STORAGE_KEYS,
  sanitizeOptions,
} from './core/defaults.js';
import {
  buildExportSnapshot,
  executePlan,
  loadBrowserState,
  restoreClosedTabsFromSnapshot,
  undoGroupChangesFromSnapshot,
} from './core/executor.js';
import { buildPlan } from './core/planner.js';

const state = {
  options: { ...DEFAULT_OPTIONS },
  browserState: null,
  plan: null,
  excludedCloseTabIds: new Set(),
  excludedGroupKeys: new Set(),
  excludedUngroupTabIds: new Set(),
  openGroupKeys: new Set(),
  groupFilter: '',
  isBusy: false,
  snapshot: null,
};

const el = {
  refreshBtn: document.getElementById('refreshBtn'),
  staleBanner: document.getElementById('staleBanner'),
  staleRefreshBtn: document.getElementById('staleRefreshBtn'),
  statusBanner: document.getElementById('statusBanner'),
  statTotalTabs: document.getElementById('statTotalTabs'),
  statDuplicates: document.getElementById('statDuplicates'),
  statGroups: document.getElementById('statGroups'),
  settingsSummaryText: document.getElementById('settingsSummaryText'),
  optScope: document.getElementById('optScope'),
  optDedupMode: document.getElementById('optDedupMode'),
  optGranularity: document.getElementById('optGranularity'),
  optMinGroupSize: document.getElementById('optMinGroupSize'),
  optExistingGroupPolicy: document.getElementById('optExistingGroupPolicy'),
  optDedupEnabled: document.getElementById('optDedupEnabled'),
  optGroupEnabled: document.getElementById('optGroupEnabled'),
  optRenameExistingGroups: document.getElementById('optRenameExistingGroups'),
  optSortByStroke: document.getElementById('optSortByStroke'),
  optMoveUngroupedToEnd: document.getElementById('optMoveUngroupedToEnd'),
  optCollapseInactive: document.getElementById('optCollapseInactive'),
  optSkipSystemTabs: document.getElementById('optSkipSystemTabs'),
  resetOptionsBtn: document.getElementById('resetOptionsBtn'),
  dupCountBadge: document.getElementById('dupCountBadge'),
  dupSelectAllBtn: document.getElementById('dupSelectAllBtn'),
  dupSelectNoneBtn: document.getElementById('dupSelectNoneBtn'),
  dupList: document.getElementById('dupList'),
  groupCountBadge: document.getElementById('groupCountBadge'),
  groupSelectAllBtn: document.getElementById('groupSelectAllBtn'),
  groupSelectNoneBtn: document.getElementById('groupSelectNoneBtn'),
  groupFilterWrap: document.getElementById('groupFilterWrap'),
  groupFilterInput: document.getElementById('groupFilterInput'),
  groupList: document.getElementById('groupList'),
  ungroupSection: document.getElementById('ungroupSection'),
  ungroupCountBadge: document.getElementById('ungroupCountBadge'),
  ungroupSelectAllBtn: document.getElementById('ungroupSelectAllBtn'),
  ungroupSelectNoneBtn: document.getElementById('ungroupSelectNoneBtn'),
  ungroupList: document.getElementById('ungroupList'),
  layoutStatusBadge: document.getElementById('layoutStatusBadge'),
  layoutList: document.getElementById('layoutList'),
  skippedTotalBadge: document.getElementById('skippedTotalBadge'),
  skippedBody: document.getElementById('skippedBody'),
  executeBtn: document.getElementById('executeBtn'),
  restoreClosedBtn: document.getElementById('restoreClosedBtn'),
  undoGroupBtn: document.getElementById('undoGroupBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
};

function showStatus(message, type = 'info') {
  if (!message) {
    el.statusBanner.hidden = true;
    el.statusBanner.textContent = '';
    return;
  }
  el.statusBanner.className = `banner banner-${type}`;
  el.statusBanner.textContent = message;
  el.statusBanner.hidden = false;
}

function createBadge(text, extraClass = '') {
  const span = document.createElement('span');
  span.className = extraClass ? `badge ${extraClass}` : 'badge';
  span.textContent = text;
  return span;
}

async function focusTab(tabId, windowId) {
  try {
    await chrome.tabs.update(tabId, { active: true });
    if (typeof windowId === 'number') {
      await chrome.windows.update(windowId, { focused: true });
    }
  } catch (error) {
    showStatus(`無法切換到分頁（可能已關閉）：${error?.message || String(error)}`, 'error');
  }
}

function syncOptionsToControls() {
  const o = state.options;
  el.optScope.value = o.scope;
  el.optDedupMode.value = o.dedupMode;
  el.optGranularity.value = o.domainGranularity;
  el.optMinGroupSize.value = String(o.minGroupSize);
  el.optExistingGroupPolicy.value = o.existingGroupPolicy;
  el.optDedupEnabled.checked = o.dedupEnabled;
  el.optGroupEnabled.checked = o.groupEnabled;
  el.optRenameExistingGroups.checked = o.renameExistingGroups;
  el.optSortByStroke.checked = o.sortByStroke;
  el.optMoveUngroupedToEnd.checked = o.moveUngroupedToEnd;
  el.optCollapseInactive.checked = o.collapseInactiveGroups;
  el.optSkipSystemTabs.checked = o.skipSystemTabs;

  const scopeLabel = o.scope === 'allWindows' ? '全視窗' : '目前視窗';
  const granLabel = o.domainGranularity === 'hostname' ? '子網域' : '主網域';
  const sortLabel = o.sortByStroke ? '筆畫排序' : '不排序';
  el.settingsSummaryText.textContent = `${scopeLabel} · ${granLabel} · ${sortLabel}`;
}

function readOptionsFromControls() {
  return sanitizeOptions({
    scope: el.optScope.value,
    dedupMode: el.optDedupMode.value,
    domainGranularity: el.optGranularity.value,
    minGroupSize: Number.parseInt(el.optMinGroupSize.value, 10),
    existingGroupPolicy: el.optExistingGroupPolicy.value,
    dedupEnabled: el.optDedupEnabled.checked,
    groupEnabled: el.optGroupEnabled.checked,
    renameExistingGroups: el.optRenameExistingGroups.checked,
    sortByStroke: el.optSortByStroke.checked,
    moveUngroupedToEnd: el.optMoveUngroupedToEnd.checked,
    collapseInactiveGroups: el.optCollapseInactive.checked,
    skipSystemTabs: el.optSkipSystemTabs.checked,
  });
}

async function saveOptions(options) {
  await chrome.storage.local.set({ [STORAGE_KEYS.OPTIONS]: options });
}

async function loadStoredData() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.OPTIONS,
    STORAGE_KEYS.LAST_SNAPSHOT,
  ]);
  const rawOptions = stored?.[STORAGE_KEYS.OPTIONS];
  state.options = sanitizeOptions(rawOptions || DEFAULT_OPTIONS);
  if (rawOptions && rawOptions.optionsVersion !== state.options.optionsVersion) {
    await saveOptions(state.options);
  }
  state.snapshot = stored?.[STORAGE_KEYS.LAST_SNAPSHOT] || null;
  syncOptionsToControls();
  renderSnapshotButtons();
}

function renderSnapshotButtons() {
  const closedCount = state.snapshot?.closedTabs?.length || 0;
  const createdGroupCount = state.snapshot?.createdGroupIds?.length || 0;
  const renamedGroupCount = state.snapshot?.renamedGroups?.length || 0;
  const totalGroupUndo = createdGroupCount + renamedGroupCount;

  el.restoreClosedBtn.hidden = closedCount === 0;
  el.restoreClosedBtn.textContent = `復原關閉分頁 (${closedCount})`;
  el.restoreClosedBtn.disabled = state.isBusy || closedCount === 0;

  el.undoGroupBtn.hidden = totalGroupUndo === 0;
  el.undoGroupBtn.textContent = `復原群組變更 (${totalGroupUndo})`;
  el.undoGroupBtn.disabled = state.isBusy || totalGroupUndo === 0;
}

function recomputeAndRender() {
  if (!state.browserState) return;
  state.plan = buildPlan({
    windows: state.browserState.windows,
    groups: state.browserState.groups,
    currentWindowId: state.browserState.currentWindowId,
    options: state.options,
    excludedCloseTabIds: state.excludedCloseTabIds,
    excludedGroupKeys: state.excludedGroupKeys,
    excludedUngroupTabIds: state.excludedUngroupTabIds,
  });
  renderPlan();
}

async function refreshBrowserState({ clearOverrides = false } = {}) {
  if (state.isBusy) return;
  if (clearOverrides) {
    state.excludedCloseTabIds.clear();
    state.excludedGroupKeys.clear();
    state.excludedUngroupTabIds.clear();
  }
  el.staleBanner.hidden = true;
  try {
    state.browserState = await loadBrowserState(state.options.scope);
    recomputeAndRender();
  } catch (error) {
    showStatus(`讀取分頁狀態失敗：${error?.message || String(error)}`, 'error');
  }
}

function renderDuplicates(plan) {
  el.dupList.replaceChildren();
  const { duplicates } = plan;
  el.dupCountBadge.textContent = `${plan.summary.selectedDuplicateCount}/${duplicates.length}`;

  if (!plan.options.dedupEnabled) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '已停用去除重複（可在上方規則設定開啟）。';
    el.dupList.append(empty);
    return;
  }

  if (duplicates.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '目前沒有發現重複的分頁。';
    el.dupList.append(empty);
    return;
  }

  for (const item of duplicates) {
    const card = document.createElement('div');
    card.className = item.selected ? 'dup-item' : 'dup-item is-unchecked';

    const row = document.createElement('div');
    row.className = 'dup-main';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'item-check';
    checkbox.checked = item.selected;
    checkbox.setAttribute('aria-label', `關閉重複分頁：${item.title}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        state.excludedCloseTabIds.delete(item.tabId);
      } else {
        state.excludedCloseTabIds.add(item.tabId);
      }
      recomputeAndRender();
    });

    const body = document.createElement('div');
    body.className = 'dup-body';

    const titleRow = document.createElement('div');
    titleRow.className = 'item-title-row';

    const titleEl = document.createElement('span');
    titleEl.className = 'item-title';
    titleEl.textContent = item.title;
    titleEl.title = item.title;
    titleRow.append(titleEl);

    if (item.active) {
      titleRow.append(createBadge('目前使用中', 'badge-warn'));
    }
    if (item.audible) {
      titleRow.append(createBadge('播放中', 'badge-warn'));
    }
    if (item.groupTitle) {
      titleRow.append(createBadge(item.groupTitle, 'badge-muted'));
    }

    const urlEl = document.createElement('div');
    urlEl.className = 'item-url';
    urlEl.textContent = item.url;
    urlEl.title = item.url;

    const keepLine = document.createElement('div');
    keepLine.className = 'dup-keep-line';
    const keepLabel = document.createElement('span');
    const keepReasons = [];
    if (item.keepTab.pinned) keepReasons.push('已釘選');
    if (item.keepTab.active) keepReasons.push('使用中');
    if (item.keepTab.groupTitle) keepReasons.push(`群組：${item.keepTab.groupTitle}`);
    const reasonText = keepReasons.length > 0 ? `（${keepReasons.join('、')}）` : '';
    keepLabel.textContent = `保留：${item.keepTab.title}${reasonText}`;
    keepLine.append(keepLabel);

    const keepJump = document.createElement('button');
    keepJump.type = 'button';
    keepJump.className = 'btn-link';
    keepJump.textContent = '看保留頁';
    keepJump.addEventListener('click', () => {
      void focusTab(item.keepTab.tabId, item.keepTab.windowId);
    });
    keepLine.append(keepJump);

    body.append(titleRow, urlEl, keepLine);

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'jump-btn';
    jumpBtn.textContent = '前往';
    jumpBtn.title = '切換檢視此重複分頁';
    jumpBtn.addEventListener('click', () => {
      void focusTab(item.tabId, item.windowId);
    });

    row.append(checkbox, body, jumpBtn);
    card.append(row);
    el.dupList.append(card);
  }
}

function renderGroupActions(plan) {
  el.groupList.replaceChildren();
  const { groupActions } = plan;
  el.groupCountBadge.textContent = `${plan.summary.selectedGroupActionCount}/${groupActions.length}`;
  el.groupFilterWrap.hidden = groupActions.length < 5;

  if (!plan.options.groupEnabled) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '已停用依網站分組（可在上方規則設定開啟）。';
    el.groupList.append(empty);
    return;
  }

  if (groupActions.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '目前沒有需要新建、併入或更名的網站群組。';
    el.groupList.append(empty);
    return;
  }

  const query = state.groupFilter.trim().toLowerCase();
  const filtered = query
    ? groupActions.filter((group) => {
        const previewTabs = group.mode === 'rename' ? group.existingTabs || [] : group.tabs;
        return (
          group.title.toLowerCase().includes(query) ||
          (group.previousTitle || '').toLowerCase().includes(query) ||
          group.siteKey.toLowerCase().includes(query) ||
          previewTabs.some(
            (tab) =>
              tab.title.toLowerCase().includes(query) || tab.url.toLowerCase().includes(query)
          )
        );
      })
    : groupActions;

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = `找不到符合「${state.groupFilter}」的群組。`;
    el.groupList.append(empty);
    return;
  }

  for (const group of filtered) {
    const card = document.createElement('div');
    card.className = group.selected ? 'group-item' : 'group-item is-unchecked';

    const header = document.createElement('div');
    header.className = 'group-header';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'item-check';
    checkbox.checked = group.selected;
    checkbox.setAttribute('aria-label', `套用群組動作：${group.title}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        state.excludedGroupKeys.delete(group.planKey);
      } else {
        state.excludedGroupKeys.add(group.planKey);
      }
      recomputeAndRender();
    });

    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.backgroundColor = GROUP_COLOR_HEX[group.color] || GROUP_COLOR_HEX.blue;

    const meta = document.createElement('div');
    meta.className = 'group-meta';

    const titleRow = document.createElement('div');
    titleRow.className = 'group-title-row';

    const titleEl = document.createElement('span');
    titleEl.className = 'group-title';
    titleEl.textContent = group.title;
    titleRow.append(titleEl);

    if (group.mode === 'merge') {
      titleRow.append(
        createBadge(group.mergedDuplicateGroupCount > 0 ? '合併重複群組' : '併入既有', 'badge-success')
      );
    } else if (group.mode === 'rename') {
      titleRow.append(createBadge('調整名稱', 'badge-warn'));
    } else {
      titleRow.append(createBadge('新建群組'));
    }

    if (group.willRename && group.mode === 'merge') {
      titleRow.append(createBadge('同步更名', 'badge-warn'));
    }

    if (group.shouldCollapse) {
      titleRow.append(createBadge('收合', 'badge-muted'));
    }

    if (!group.isCurrentWindow && plan.windowCount > 1) {
      titleRow.append(createBadge(`視窗 #${group.windowId}`, 'badge-muted'));
    }

    const subEl = document.createElement('div');
    subEl.className = 'group-sub';
    if (group.mode === 'merge') {
      subEl.textContent = `加入 ${group.tabs.length} 頁（既有 ${group.existingTabCount} 頁 → 共 ${group.totalTabCountAfter} 頁）`;
    } else if (group.mode === 'rename') {
      subEl.textContent = `既有群組（共 ${group.existingTabCount} 頁）${group.isMixedGroup ? ' · 依主要網站命名' : ''}`;
    } else {
      subEl.textContent = `將集中 ${group.tabs.length} 個分頁`;
    }

    meta.append(titleRow, subEl);

    if (group.willRename) {
      const renameEl = document.createElement('div');
      renameEl.className = 'rename-note';
      const oldLabel = (group.previousTitle || '').trim() || '（未命名群組）';
      renameEl.textContent = `原名稱「${oldLabel}」→「${group.title}」`;
      meta.append(renameEl);
    }

    header.append(checkbox, dot, meta);
    card.append(header);

    const previewTabs = group.mode === 'rename' ? group.existingTabs || [] : group.tabs;
    const details = document.createElement('details');
    details.className = 'group-tabs-details';
    details.open = state.openGroupKeys.has(group.planKey);
    details.addEventListener('toggle', () => {
      if (details.open) {
        state.openGroupKeys.add(group.planKey);
      } else {
        state.openGroupKeys.delete(group.planKey);
      }
    });

    const summary = document.createElement('summary');
    summary.className = 'group-tabs-summary';
    summary.textContent =
      group.mode === 'rename'
        ? `群組內現有 ${previewTabs.length} 個分頁`
        : `包含 ${previewTabs.length} 個待加入分頁`;
    details.append(summary);

    const tabList = document.createElement('div');
    tabList.className = 'group-tabs-list';

    for (const tab of previewTabs) {
      const tabRow = document.createElement('div');
      tabRow.className = 'group-tab-row';

      const info = document.createElement('div');
      info.className = 'group-tab-info';

      const tabTitle = document.createElement('div');
      tabTitle.className = 'group-tab-title';
      const suffix =
        group.mode !== 'rename' && tab.fromGroupTitle ? `（原：${tab.fromGroupTitle}）` : '';
      tabTitle.textContent = `${tab.active ? '● ' : ''}${tab.title}${suffix}`;
      tabTitle.title = tab.title;

      const tabUrl = document.createElement('div');
      tabUrl.className = 'group-tab-url';
      tabUrl.textContent = tab.url;
      tabUrl.title = tab.url;

      info.append(tabTitle, tabUrl);

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'jump-btn';
      jumpBtn.textContent = '前往';
      jumpBtn.addEventListener('click', () => {
        void focusTab(tab.tabId, tab.windowId);
      });

      tabRow.append(info, jumpBtn);
      tabList.append(tabRow);
    }

    details.append(tabList);
    card.append(details);
    el.groupList.append(card);
  }
}

function renderUngroupActions(plan) {
  el.ungroupList.replaceChildren();
  const actions = plan.ungroupActions || [];
  el.ungroupSection.hidden = actions.length === 0;
  if (actions.length === 0) return;

  el.ungroupCountBadge.textContent = `${plan.summary.selectedUngroupActionCount}/${actions.length}`;

  for (const item of actions) {
    const card = document.createElement('div');
    card.className = item.selected ? 'dup-item' : 'dup-item is-unchecked';

    const row = document.createElement('div');
    row.className = 'dup-main';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'item-check';
    checkbox.checked = item.selected;
    checkbox.setAttribute('aria-label', `移出舊群組：${item.title}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        state.excludedUngroupTabIds.delete(item.tabId);
      } else {
        state.excludedUngroupTabIds.add(item.tabId);
      }
      recomputeAndRender();
    });

    const body = document.createElement('div');
    body.className = 'dup-body';

    const titleRow = document.createElement('div');
    titleRow.className = 'item-title-row';

    const titleEl = document.createElement('span');
    titleEl.className = 'item-title';
    titleEl.textContent = item.title;
    titleEl.title = item.title;
    titleRow.append(titleEl);
    titleRow.append(createBadge(`原：${item.fromGroupTitle}`, 'badge-muted'));

    const urlEl = document.createElement('div');
    urlEl.className = 'item-url';
    urlEl.textContent = item.url;
    urlEl.title = item.url;

    const reasonEl = document.createElement('div');
    reasonEl.className = 'dup-keep-line';
    reasonEl.textContent = item.siteKey
      ? `網站 ${item.siteKey} 未達群組頁數，移出改放最後群組下方`
      : '非一般網頁，移出網站群組改放底部';

    body.append(titleRow, urlEl, reasonEl);

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'jump-btn';
    jumpBtn.textContent = '前往';
    jumpBtn.addEventListener('click', () => {
      void focusTab(item.tabId, item.windowId);
    });

    row.append(checkbox, body, jumpBtn);
    card.append(row);
    el.ungroupList.append(card);
  }
}

function renderLayoutSummary(plan) {
  el.layoutList.replaceChildren();
  const { layout, options } = plan;

  if (!options.sortByStroke && !options.moveUngroupedToEnd) {
    el.layoutStatusBadge.className = 'badge badge-muted';
    el.layoutStatusBadge.textContent = '已停用';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '已停用筆畫排序與未分組靠底（可在上方規則設定開啟）。';
    el.layoutList.append(empty);
    return;
  }

  if (layout.needsLayoutAction) {
    el.layoutStatusBadge.className = 'badge';
    el.layoutStatusBadge.textContent = '將自動調整';
  } else {
    el.layoutStatusBadge.className = 'badge badge-success';
    el.layoutStatusBadge.textContent = '排列已整齊';
  }

  const rows = [];
  if (options.sortByStroke) {
    rows.push([
      '群組與分頁依筆畫順序排列',
      layout.needsGroupStrokeSort || layout.needsTabStrokeSortInGroups || layout.needsUngroupedStrokeSort
        ? '將重新排序'
        : '已符合順序',
      layout.needsGroupStrokeSort || layout.needsTabStrokeSortInGroups || layout.needsUngroupedStrokeSort
        ? ''
        : 'badge-muted',
    ]);
  }
  if (options.moveUngroupedToEnd) {
    const label =
      layout.totalInterleavedUngrouped > 0
        ? `未分組分頁移至最後群組下方（目前 ${layout.totalInterleavedUngrouped} 頁交錯）`
        : `未分組分頁置於最後群組下方（共 ${layout.totalUngroupedAfter} 頁）`;
    rows.push([
      label,
      layout.needsUngroupedMove ? '將移動靠底' : '無交錯',
      layout.needsUngroupedMove ? 'badge-warn' : 'badge-muted',
    ]);
  }

  for (const [text, statusText, badgeClass] of rows) {
    const row = document.createElement('div');
    row.className = 'layout-item';
    const textEl = document.createElement('span');
    textEl.className = 'layout-item-text';
    textEl.textContent = text;
    row.append(textEl, createBadge(statusText, badgeClass));
    el.layoutList.append(row);
  }
}

function renderSkipped(plan) {
  el.skippedBody.replaceChildren();
  const { skipped } = plan;
  const rows = [
    ['已釘選分頁（固定在最上方，不關閉、不入群）', skipped.pinnedTabs.length],
    ['系統分頁（chrome://、edge://、擴充功能頁等）', skipped.systemTabs.length],
    ['已在既有群組中（保留原所屬群組）', skipped.alreadyGroupedTabs.length],
    ['未達最小成群頁數的單一網站分頁（將放最後群組下方）', skipped.belowThresholdTabs.length],
    ['非 http(s) 網頁（如本機檔案）', skipped.unsupportedTabs.length],
  ];

  const totalSkipped = rows.reduce((sum, [, count]) => sum + count, 0);
  el.skippedTotalBadge.textContent = String(totalSkipped);

  for (const [label, count] of rows) {
    const row = document.createElement('div');
    row.className = 'skipped-row';

    const labelEl = document.createElement('span');
    labelEl.className = 'skipped-label';
    labelEl.textContent = label;

    const countEl = document.createElement('strong');
    countEl.textContent = `${count} 頁`;

    row.append(labelEl, countEl);
    el.skippedBody.append(row);
  }
}

function renderExecuteButton(plan) {
  const dupCount = plan.summary.selectedDuplicateCount;
  const groupCount = plan.summary.selectedGroupActionCount;
  const ungroupCount = plan.summary.selectedUngroupActionCount || 0;
  const needsLayout = plan.summary.needsLayoutAction;

  if (state.isBusy) {
    el.executeBtn.disabled = true;
    el.executeBtn.textContent = '整理執行中…';
    return;
  }

  if (dupCount === 0 && groupCount === 0 && ungroupCount === 0 && !needsLayout) {
    el.executeBtn.disabled = true;
    el.executeBtn.textContent = '目前分頁與群組已整理完成';
    return;
  }

  const parts = [];
  if (dupCount > 0) parts.push(`關閉 ${dupCount} 重複`);
  if (groupCount > 0) parts.push(`調整 ${groupCount} 群組`);
  if (ungroupCount > 0) parts.push(`移出 ${ungroupCount} 頁`);
  if (needsLayout) parts.push('筆畫排序靠底');

  el.executeBtn.disabled = false;
  el.executeBtn.textContent = `執行整理：${parts.join(' ＋ ')}`;
}

function renderPlan() {
  const plan = state.plan;
  if (!plan) return;

  el.statTotalTabs.textContent = String(plan.totalTabs);
  el.statDuplicates.textContent = String(plan.summary.selectedDuplicateCount);
  el.statGroups.textContent = String(plan.summary.selectedGroupActionCount);

  renderDuplicates(plan);
  renderGroupActions(plan);
  renderUngroupActions(plan);
  renderLayoutSummary(plan);
  renderSkipped(plan);
  renderExecuteButton(plan);
  renderSnapshotButtons();
}

async function handleExecute() {
  if (state.isBusy || !state.plan) return;

  state.isBusy = true;
  showStatus('', 'info');
  renderExecuteButton(state.plan);
  renderSnapshotButtons();

  try {
    const result = await executePlan(state.plan);
    const stored = await chrome.storage.local.get(STORAGE_KEYS.LAST_SNAPSHOT);
    state.snapshot = stored?.[STORAGE_KEYS.LAST_SNAPSHOT] || null;

    const pieces = [];
    if (result.closedCount > 0) pieces.push(`已關閉 ${result.closedCount} 個重複分頁`);
    if (result.createdGroupsCount > 0) pieces.push(`新建 ${result.createdGroupsCount} 個群組`);
    if (result.mergedGroupsCount > 0) pieces.push(`併入 ${result.mergedGroupsCount} 個既有群組`);
    if (result.renamedGroupsCount > 0) pieces.push(`更名 ${result.renamedGroupsCount} 個舊群組`);
    if (result.ungroupedTabsCount > 0) pieces.push(`移出 ${result.ungroupedTabsCount} 個混雜／單頁舊群組分頁`);
    if (result.reorderedWindowsCount > 0) pieces.push('已依筆畫排序並將未分組分頁移至底部');

    if (result.errors.length > 0) {
      showStatus(
        `${pieces.join('、') || '已完成部分操作'}；另有 ${result.errors.length} 項提醒：${result.errors[0]}`,
        'error'
      );
    } else if (pieces.length > 0) {
      showStatus(`整理完成：${pieces.join('、')}。`, 'success');
    } else {
      showStatus('沒有分頁需要變更。', 'info');
    }
  } catch (error) {
    showStatus(`執行整理時發生錯誤：${error?.message || String(error)}`, 'error');
  } finally {
    state.isBusy = false;
    await refreshBrowserState({ clearOverrides: true });
  }
}

async function handleRestoreClosed() {
  if (state.isBusy) return;
  state.isBusy = true;
  renderSnapshotButtons();
  try {
    const result = await restoreClosedTabsFromSnapshot();
    const stored = await chrome.storage.local.get(STORAGE_KEYS.LAST_SNAPSHOT);
    state.snapshot = stored?.[STORAGE_KEYS.LAST_SNAPSHOT] || null;

    if (result.errors.length > 0) {
      showStatus(
        `已還原 ${result.restoredCount} 個分頁，${result.errors.length} 項失敗：${result.errors[0]}`,
        'error'
      );
    } else {
      showStatus(`已重新開啟上次關閉的 ${result.restoredCount} 個分頁。`, 'success');
    }
  } catch (error) {
    showStatus(`還原分頁失敗：${error?.message || String(error)}`, 'error');
  } finally {
    state.isBusy = false;
    await refreshBrowserState({ clearOverrides: true });
  }
}

async function handleUndoGroupChanges() {
  if (state.isBusy) return;
  state.isBusy = true;
  renderSnapshotButtons();
  try {
    const result = await undoGroupChangesFromSnapshot();
    const stored = await chrome.storage.local.get(STORAGE_KEYS.LAST_SNAPSHOT);
    state.snapshot = stored?.[STORAGE_KEYS.LAST_SNAPSHOT] || null;

    const pieces = [];
    if (result.ungroupedGroupsCount > 0) {
      pieces.push(`已解散 ${result.ungroupedGroupsCount} 個新建群組`);
    }
    if (result.restoredTitlesCount > 0) {
      pieces.push(`已還原 ${result.restoredTitlesCount} 個舊群組名稱`);
    }

    if (result.errors.length > 0) {
      showStatus(
        `${pieces.join('、') || '部分復原完成'}，${result.errors.length} 項失敗：${result.errors[0]}`,
        'error'
      );
    } else {
      showStatus(`${pieces.join('、') || '沒有可復原的群組變更'}。`, 'success');
    }
  } catch (error) {
    showStatus(`復原群組變更失敗：${error?.message || String(error)}`, 'error');
  } finally {
    state.isBusy = false;
    await refreshBrowserState({ clearOverrides: true });
  }
}

function handleExportJson() {
  if (!state.browserState) return;
  const snapshot = buildExportSnapshot(state.browserState);
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `tabs-backup-${stamp}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showStatus('已匯出目前分頁與群組清單（JSON）。', 'success');
}

function bindEvents() {
  el.refreshBtn.addEventListener('click', () => {
    showStatus('', 'info');
    void refreshBrowserState({ clearOverrides: false });
  });

  el.staleRefreshBtn.addEventListener('click', () => {
    void refreshBrowserState({ clearOverrides: false });
  });

  const optionControls = [
    el.optScope,
    el.optDedupMode,
    el.optGranularity,
    el.optMinGroupSize,
    el.optExistingGroupPolicy,
    el.optDedupEnabled,
    el.optGroupEnabled,
    el.optRenameExistingGroups,
    el.optSortByStroke,
    el.optMoveUngroupedToEnd,
    el.optCollapseInactive,
    el.optSkipSystemTabs,
  ];

  for (const control of optionControls) {
    control.addEventListener('change', async () => {
      const prevScope = state.options.scope;
      state.options = readOptionsFromControls();
      syncOptionsToControls();
      await saveOptions(state.options);
      if (state.options.scope !== prevScope) {
        await refreshBrowserState({ clearOverrides: true });
      } else {
        recomputeAndRender();
      }
    });
  }

  el.resetOptionsBtn.addEventListener('click', async () => {
    state.options = { ...DEFAULT_OPTIONS };
    syncOptionsToControls();
    await saveOptions(state.options);
    await refreshBrowserState({ clearOverrides: true });
    showStatus('已重設為預設整理規則。', 'info');
  });

  el.dupSelectAllBtn.addEventListener('click', () => {
    state.excludedCloseTabIds.clear();
    recomputeAndRender();
  });

  el.dupSelectNoneBtn.addEventListener('click', () => {
    if (!state.plan) return;
    for (const item of state.plan.duplicates) {
      state.excludedCloseTabIds.add(item.tabId);
    }
    recomputeAndRender();
  });

  el.groupSelectAllBtn.addEventListener('click', () => {
    state.excludedGroupKeys.clear();
    recomputeAndRender();
  });

  el.groupSelectNoneBtn.addEventListener('click', () => {
    if (!state.plan) return;
    for (const group of state.plan.groupActions) {
      state.excludedGroupKeys.add(group.planKey);
    }
    recomputeAndRender();
  });

  el.ungroupSelectAllBtn.addEventListener('click', () => {
    state.excludedUngroupTabIds.clear();
    recomputeAndRender();
  });

  el.ungroupSelectNoneBtn.addEventListener('click', () => {
    if (!state.plan) return;
    for (const item of state.plan.ungroupActions || []) {
      state.excludedUngroupTabIds.add(item.tabId);
    }
    recomputeAndRender();
  });

  el.groupFilterInput.addEventListener('input', () => {
    state.groupFilter = el.groupFilterInput.value;
    if (state.plan) {
      renderGroupActions(state.plan);
    }
  });

  el.executeBtn.addEventListener('click', () => {
    void handleExecute();
  });

  el.restoreClosedBtn.addEventListener('click', () => {
    void handleRestoreClosed();
  });

  el.undoGroupBtn.addEventListener('click', () => {
    void handleUndoGroupChanges();
  });

  el.exportJsonBtn.addEventListener('click', handleExportJson);

  let staleTimer = null;
  const markStale = () => {
    if (state.isBusy) return;
    clearTimeout(staleTimer);
    staleTimer = setTimeout(() => {
      if (!state.isBusy) {
        el.staleBanner.hidden = false;
      }
    }, 300);
  };

  chrome.tabs.onCreated.addListener(markStale);
  chrome.tabs.onRemoved.addListener(markStale);
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (changeInfo.url || changeInfo.pinned !== undefined || changeInfo.groupId !== undefined) {
      markStale();
    }
  });
  chrome.tabs.onMoved.addListener(markStale);
  chrome.tabGroups?.onCreated?.addListener(markStale);
  chrome.tabGroups?.onRemoved?.addListener(markStale);
  chrome.tabGroups?.onUpdated?.addListener(markStale);
}

async function init() {
  bindEvents();
  await loadStoredData();
  await refreshBrowserState({ clearOverrides: true });
}

void init();
