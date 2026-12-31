import assert from 'node:assert/strict';
import test from 'node:test';
import { OPTIONS_VERSION, sanitizeOptions } from '../core/defaults.js';
import { buildPlan } from '../core/planner.js';

function makeTab(overrides) {
  return {
    id: 1,
    windowId: 100,
    index: 0,
    title: 'Tab',
    url: 'https://example.com',
    pinned: false,
    active: false,
    audible: false,
    groupId: -1,
    ...overrides,
  };
}

test('sanitizeOptions migrates legacy v1 stored ungroupedOnly to v2 default regroupAll while honoring explicit v2 choices', () => {
  const migrated = sanitizeOptions({
    scope: 'currentWindow',
    dedupMode: 'standard',
    existingGroupPolicy: 'ungroupedOnly',
  });
  assert.equal(migrated.optionsVersion, OPTIONS_VERSION);
  assert.equal(migrated.existingGroupPolicy, 'regroupAll');

  const explicitV2 = sanitizeOptions({
    optionsVersion: OPTIONS_VERSION,
    scope: 'currentWindow',
    dedupMode: 'standard',
    existingGroupPolicy: 'ungroupedOnly',
  });
  assert.equal(explicitV2.existingGroupPolicy, 'ungroupedOnly');
});

test('dedup preserves pinned, active, audible, grouped, and earliest tabs in priority order and never closes pinned tabs', () => {
  const tabs = [
    makeTab({ id: 1, index: 0, url: 'https://github.com/a/b', title: 'Early' }),
    makeTab({ id: 2, index: 1, url: 'https://github.com/a/b#section', title: 'Active', active: true }),
    makeTab({ id: 3, index: 2, url: 'https://github.com/a/b/', title: 'Grouped', groupId: 10 }),
    makeTab({ id: 4, index: 3, url: 'https://pinned.dev/', title: 'Pin 1', pinned: true }),
    makeTab({ id: 5, index: 4, url: 'https://pinned.dev/', title: 'Pin 2', pinned: true }),
    makeTab({ id: 6, index: 5, url: 'https://pinned.dev/', title: 'Unpinned dup', pinned: false }),
  ];

  const plan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups: [{ id: 10, windowId: 100, title: 'Work', color: 'blue', collapsed: false }],
    currentWindowId: 100,
  });

  const closedIds = plan.duplicates.map((d) => d.tabId).sort((a, b) => a - b);
  assert.deepEqual(closedIds, [1, 3, 6]);
  const dupForGithub = plan.duplicates.find((d) => d.tabId === 1);
  assert.equal(dupForGithub.keepTab.tabId, 2);
});

test('default regroupAll disbands mixed single-tab old groups and keeps every group strictly single-site', () => {
  const tabs = [
    // Old mixed group with 4 distinct 1-tab sites (previously misnamed alpha.test!)
    makeTab({ id: 1, index: 0, title: 'Site A', url: 'https://app.alpha.test/', groupId: 10 }),
    makeTab({ id: 2, index: 1, title: 'Site B', url: 'https://beta.test/', groupId: 10 }),
    makeTab({ id: 3, index: 2, title: 'Site C', url: 'https://gamma.test/', groupId: 10 }),
    makeTab({ id: 4, index: 3, title: 'Shared 1', url: 'https://a.shared.example.org/', groupId: 10 }),
    // Existing google.com group with a stray github.com tab and a stray 1-tab site
    makeTab({ id: 5, index: 4, title: 'Gmail', url: 'https://mail.google.com/', groupId: 20 }),
    makeTab({ id: 6, index: 5, title: 'Docs', url: 'https://docs.google.com/', groupId: 20 }),
    makeTab({ id: 7, index: 6, title: 'Stray GitHub', url: 'https://github.com/org/sample', groupId: 20 }),
    makeTab({ id: 8, index: 7, title: 'Stray Solo', url: 'https://delta.test/c/1', groupId: 20 }),
    // Existing github.com group
    makeTab({ id: 9, index: 8, title: 'GH 1', url: 'https://github.com/org/a', groupId: 30 }),
    makeTab({ id: 10, index: 9, title: 'GH 2', url: 'https://github.com/org/b', groupId: 30 }),
    // Lonely 1-tab old group
    makeTab({ id: 11, index: 10, title: 'Solo Site', url: 'https://solo-user.example.net/demo', groupId: 40 }),
    // Ungrouped shared.example.org tab that pairs with tab 4 -> forms clean example.org group!
    makeTab({ id: 12, index: 11, title: 'Shared 2', url: 'https://b.shared.example.org/', groupId: -1 }),
  ];

  const groups = [
    { id: 10, windowId: 100, title: 'alpha.test', color: 'blue', collapsed: false },
    { id: 20, windowId: 100, title: 'google.com', color: 'blue', collapsed: false },
    { id: 30, windowId: 100, title: 'github.com', color: 'purple', collapsed: false },
    { id: 40, windowId: 100, title: 'example.net', color: 'orange', collapsed: false },
  ];

  const plan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups,
    currentWindowId: 100,
  });

  // alpha.test must NOT remain as a group (only 1 tab < minGroupSize 2)
  assert.equal(plan.groupActions.some((g) => g.siteKey === 'alpha.test'), false);
  // example.net (1 tab) must be ungrouped
  assert.ok(plan.ungroupTabIds.includes(11));
  // Tabs 1, 2, 3, 8, 11 (all single-tab sites inside old groups) are scheduled to ungroup
  assert.deepEqual([...plan.ungroupTabIds].sort((a, b) => a - b), [1, 2, 3, 8, 11]);

  // Stray GitHub tab (id 7) moves out of google.com into github.com
  const gh = plan.groupActions.find((g) => g.siteKey === 'github.com');
  assert.equal(gh.mode, 'merge');
  assert.equal(gh.targetGroupId, 30);
  assert.deepEqual(gh.tabs.map((t) => t.tabId), [7]);

  // Tab 4 (from old alpha.test) + Tab 12 (ungrouped) form a clean 2-tab example.org group
  const paired = plan.groupActions.find((g) => g.siteKey === 'example.org');
  assert.ok(paired);
  assert.equal(paired.totalTabCountAfter, 2);
});

test('ungroupedOnly mode never renames a mixed-site manual group to an arbitrary website name', () => {
  const tabs = [
    makeTab({ id: 1, index: 0, url: 'https://app.alpha.test/', groupId: 10 }),
    makeTab({ id: 2, index: 1, url: 'https://beta.test/', groupId: 10 }),
    makeTab({ id: 3, index: 2, url: 'https://gamma.test/', groupId: 10 }),
    // Homogeneous old group "筆記" -> CAN safely be renamed to notion.so
    makeTab({ id: 4, index: 3, url: 'https://www.notion.so/p1', groupId: 20 }),
    makeTab({ id: 5, index: 4, url: 'https://www.notion.so/p2', groupId: 20 }),
  ];
  const groups = [
    { id: 10, windowId: 100, title: '工具收藏', color: 'blue', collapsed: false },
    { id: 20, windowId: 100, title: '筆記', color: 'yellow', collapsed: false },
  ];

  const plan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups,
    currentWindowId: 100,
    options: { optionsVersion: OPTIONS_VERSION, existingGroupPolicy: 'ungroupedOnly', renameExistingGroups: true },
  });

  // Mixed manual group "工具收藏" is untouched (never falsely renamed to alpha.test!)
  assert.equal(plan.groupActions.some((g) => g.targetGroupId === 10), false);
  // Homogeneous group "筆記" IS renamed to notion.so
  const notion = plan.groupActions.find((g) => g.targetGroupId === 20);
  assert.equal(notion.mode, 'rename');
  assert.equal(notion.title, 'notion.so');
});

test('groups websites dynamically, merges into existing matching group, and normalizes old group title by default', () => {
  const tabs = [
    makeTab({ id: 1, index: 0, url: 'https://github.com/org/repo1', groupId: 50 }),
    makeTab({ id: 2, index: 1, url: 'https://gist.github.com/user/1', groupId: -1 }),
    makeTab({ id: 3, index: 2, url: 'https://docs.github.com/en', groupId: -1 }),
    makeTab({ id: 4, index: 3, url: 'https://developer.mozilla.org/en-US/docs/Web' }),
    makeTab({ id: 5, index: 4, url: 'https://hacks.mozilla.org/post', active: true }),
    makeTab({ id: 6, index: 5, url: 'https://single-site.org/only-one' }),
    makeTab({ id: 7, index: 6, url: 'edge://settings/appearance' }),
  ];

  const plan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups: [{ id: 50, windowId: 100, title: 'GitHub', color: 'purple', collapsed: false }],
    currentWindowId: 100,
    options: { collapseInactiveGroups: true, minGroupSize: 2 },
  });

  assert.equal(plan.duplicates.length, 0);
  assert.equal(plan.groupActions.length, 2);

  const githubAction = plan.groupActions.find((g) => g.siteKey === 'github.com');
  assert.equal(githubAction.mode, 'merge');
  assert.equal(githubAction.targetGroupId, 50);
  assert.equal(githubAction.title, 'github.com');
  assert.equal(githubAction.previousTitle, 'GitHub');
  assert.equal(githubAction.willRename, true);
  assert.equal(githubAction.color, 'purple');
  assert.deepEqual(
    githubAction.tabs.map((t) => t.tabId).sort((a, b) => a - b),
    [2, 3]
  );
  assert.equal(githubAction.shouldCollapse, true);

  const mozillaAction = plan.groupActions.find((g) => g.siteKey === 'mozilla.org');
  assert.equal(mozillaAction.mode, 'create');
  assert.equal(mozillaAction.title, 'mozilla.org');
  assert.equal(mozillaAction.containsActiveTab, true);
  assert.equal(mozillaAction.shouldCollapse, false);

  assert.equal(plan.skipped.belowThresholdTabs.length, 1);
  assert.equal(plan.skipped.belowThresholdTabs[0].tabId, 6);
  assert.equal(plan.skipped.systemTabs.length, 1);
  assert.equal(plan.skipped.systemTabs[0].tabId, 7);
});

test('consolidates duplicate same-site existing groups instead of leaving two github.com groups', () => {
  const tabsA = [
    makeTab({ id: 1, index: 0, title: 'Repo 1', url: 'https://github.com/a/1', groupId: 10 }),
    makeTab({ id: 2, index: 1, title: 'Repo 2', url: 'https://github.com/a/2', groupId: 10 }),
    makeTab({ id: 3, index: 2, title: 'Repo 3', url: 'https://github.com/b/1', groupId: 20 }),
    makeTab({ id: 4, index: 3, title: 'Repo 4', url: 'https://github.com/b/2', groupId: 20, active: true }),
  ];
  const groupsA = [
    { id: 10, windowId: 100, title: 'github.com', color: 'purple', collapsed: false },
    { id: 20, windowId: 100, title: 'github.com', color: 'blue', collapsed: false },
  ];

  const planA = buildPlan({
    windows: [{ id: 100, focused: true, tabs: tabsA }],
    groups: groupsA,
    currentWindowId: 100,
  });

  const ghActionsA = planA.groupActions.filter((g) => g.siteKey === 'github.com');
  assert.equal(ghActionsA.length, 1);
  assert.equal(ghActionsA[0].mode, 'merge');
  assert.equal(ghActionsA[0].targetGroupId, 20);
  assert.deepEqual(ghActionsA[0].tabs.map((t) => t.tabId).sort((a, b) => a - b), [1, 2]);
  assert.equal(planA.layout.totalGroupsAfter, 1);

  // Also works in ungroupedOnly mode
  const planAUngrouped = buildPlan({
    windows: [{ id: 100, focused: true, tabs: tabsA }],
    groups: groupsA,
    currentWindowId: 100,
    options: { optionsVersion: OPTIONS_VERSION, existingGroupPolicy: 'ungroupedOnly', renameExistingGroups: true },
  });
  assert.equal(planAUngrouped.groupActions.filter((g) => g.siteKey === 'github.com').length, 1);
  assert.equal(planAUngrouped.layout.totalGroupsAfter, 1);
});

test('detects interleaved ungrouped tabs and out-of-stroke-order layout needs', () => {
  const tabs = [
    makeTab({ id: 1, index: 0, title: '臉書頁面', url: 'https://single.org/fb', groupId: -1 }),
    makeTab({ id: 2, index: 1, title: '中文B', url: 'https://z.example.com/b', groupId: 10 }),
    makeTab({ id: 3, index: 2, title: '一頁A', url: 'https://z.example.com/a', groupId: 10 }),
    makeTab({ id: 4, index: 3, title: '穿插未分組', url: 'https://other.org/mid', groupId: -1 }),
    makeTab({ id: 5, index: 4, title: '說明1', url: 'https://a.example.com/1', groupId: 20 }),
    makeTab({ id: 6, index: 5, title: '說明2', url: 'https://a.example.com/2', groupId: 20 }),
  ];
  const groups = [
    { id: 10, windowId: 100, title: '臉書群組', color: 'blue', collapsed: false },
    { id: 20, windowId: 100, title: '一號群組', color: 'green', collapsed: false },
  ];

  const plan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups,
    currentWindowId: 100,
    options: {
      optionsVersion: OPTIONS_VERSION,
      existingGroupPolicy: 'ungroupedOnly',
      renameExistingGroups: false,
      sortByStroke: true,
      moveUngroupedToEnd: true,
    },
  });

  assert.equal(plan.layout.needsLayoutAction, true);
  assert.equal(plan.layout.needsGroupStrokeSort, true);
  assert.equal(plan.layout.needsTabStrokeSortInGroups, true);
  assert.equal(plan.layout.needsUngroupedMove, true);
  assert.equal(plan.layout.totalInterleavedUngrouped, 2);

  const cleanTabs = [
    makeTab({ id: 10, index: 0, title: 'Pin', url: 'https://pin.dev', pinned: true }),
    makeTab({ id: 11, index: 1, title: '一頁', url: 'https://a.com/1', groupId: 1 }),
    makeTab({ id: 12, index: 2, title: '中文', url: 'https://a.com/2', groupId: 1 }),
    makeTab({ id: 13, index: 3, title: '說明1', url: 'https://b.com/1', groupId: 2 }),
    makeTab({ id: 16, index: 4, title: '說明2', url: 'https://b.com/2', groupId: 2 }),
    makeTab({ id: 14, index: 5, title: '一號未分組', url: 'https://solo1.org' }),
    makeTab({ id: 15, index: 6, title: '臉書未分組', url: 'https://solo2.org' }),
  ];
  const cleanGroups = [
    { id: 1, windowId: 100, title: 'a.com', color: 'blue', collapsed: false },
    { id: 2, windowId: 100, title: 'b.com', color: 'green', collapsed: false },
  ];
  const cleanPlan = buildPlan({
    windows: [{ id: 100, focused: true, tabs: cleanTabs }],
    groups: cleanGroups,
    currentWindowId: 100,
  });
  assert.equal(cleanPlan.layout.needsLayoutAction, false);
  assert.equal(cleanPlan.layout.totalInterleavedUngrouped, 0);
});

test('unchecking a duplicate in preview keeps it eligible for website grouping', () => {
  const tabs = [
    makeTab({ id: 1, index: 0, url: 'https://github.com/org/repo' }),
    makeTab({ id: 2, index: 1, url: 'https://github.com/org/repo#top' }),
  ];

  const defaultPlan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups: [],
    currentWindowId: 100,
    options: { minGroupSize: 2 },
  });
  assert.equal(defaultPlan.summary.selectedDuplicateCount, 1);
  assert.equal(defaultPlan.groupActions.length, 0);

  const keptPlan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups: [],
    currentWindowId: 100,
    options: { minGroupSize: 2 },
    excludedCloseTabIds: new Set([2]),
  });
  assert.equal(keptPlan.summary.selectedDuplicateCount, 0);
  assert.equal(keptPlan.groupActions.length, 1);
  assert.deepEqual(keptPlan.groupActions[0].tabs.map((t) => t.tabId).sort((a, b) => a - b), [1, 2]);
});

test('does not merge into an existing group whose only tab is closed as a duplicate', () => {
  const tabs = [
    makeTab({ id: 1, index: 0, url: 'https://github.com/org/a', active: true, groupId: -1 }),
    makeTab({ id: 2, index: 1, url: 'https://github.com/org/a', active: false, groupId: 77 }),
    makeTab({ id: 3, index: 2, url: 'https://github.com/org/b', active: false, groupId: -1 }),
  ];

  const plan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups: [{ id: 77, windowId: 100, title: 'GitHub', color: 'purple', collapsed: false }],
    currentWindowId: 100,
  });

  assert.deepEqual(plan.duplicates.map((d) => d.tabId), [2]);
  assert.equal(plan.groupActions.length, 1);
  assert.equal(plan.groupActions[0].mode, 'create');
  assert.equal(plan.groupActions[0].targetGroupId, null);
});

test('supports pendingUrl fallback and multi-window isolation for groups', () => {
  const win1 = {
    id: 1,
    focused: true,
    tabs: [
      makeTab({ id: 10, windowId: 1, index: 0, url: '', pendingUrl: 'https://github.com/x/1' }),
      makeTab({ id: 11, windowId: 1, index: 1, url: 'https://github.com/x/2' }),
    ],
  };
  const win2 = {
    id: 2,
    focused: false,
    tabs: [
      makeTab({ id: 20, windowId: 2, index: 0, url: 'https://github.com/x/1' }),
      makeTab({ id: 21, windowId: 2, index: 1, url: 'https://github.com/y/1' }),
      makeTab({ id: 22, windowId: 2, index: 2, url: 'https://github.com/y/2' }),
    ],
  };

  const plan = buildPlan({
    windows: [win1, win2],
    groups: [],
    currentWindowId: 1,
    options: { scope: 'allWindows', minGroupSize: 2 },
  });

  assert.deepEqual(plan.duplicates.map((d) => d.tabId), [20]);
  assert.equal(plan.groupActions.length, 2);
});

test('groups multiple *.github.io subdomains into a single github.io group separate from github.com', () => {
  const tabs = [
    makeTab({ id: 1, index: 0, title: 'Repo 1', url: 'https://github.com/org/a', groupId: 10 }),
    makeTab({ id: 2, index: 1, title: 'Repo 2', url: 'https://github.com/org/b', groupId: 10 }),
    makeTab({ id: 3, index: 2, title: '教學一', url: 'https://alice.github.io/guide/', groupId: -1 }),
    makeTab({ id: 4, index: 3, title: 'Docs', url: 'https://bob.github.io/docs/', groupId: -1 }),
    makeTab({ id: 5, index: 4, title: 'Notes', url: 'https://carol.github.io/notes/', groupId: -1 }),
  ];
  const groups = [{ id: 10, windowId: 100, title: 'github.com', color: 'purple', collapsed: false }];

  const plan = buildPlan({
    windows: [{ id: 100, focused: true, tabs }],
    groups,
    currentWindowId: 100,
  });

  // github.com stays untouched; all 3 *.github.io tabs form one new github.io group
  assert.equal(plan.groupActions.length, 1);
  assert.equal(plan.groupActions[0].mode, 'create');
  assert.equal(plan.groupActions[0].title, 'github.io');
  assert.deepEqual(
    plan.groupActions[0].tabs.map((t) => t.tabId).sort((a, b) => a - b),
    [3, 4, 5]
  );
});
