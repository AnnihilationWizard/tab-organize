import { sanitizeOptions } from './defaults.js';
import {
  compareByStroke,
  compareTabsByStroke,
  extractSiteKey,
  getPrimarySiteLabel,
  getTabUrl,
  isSystemUrl,
  normalizeUrlForDedup,
  pickDeterministicColor,
} from './normalize.js';

function hasGroup(tab) {
  return typeof tab?.groupId === 'number' && tab.groupId >= 0;
}

function compareKeepPriority(a, b, currentWindowId) {
  if (Boolean(a.pinned) !== Boolean(b.pinned)) {
    return a.pinned ? -1 : 1;
  }

  const aCurrentActive = Boolean(a.active && a.windowId === currentWindowId);
  const bCurrentActive = Boolean(b.active && b.windowId === currentWindowId);
  if (aCurrentActive !== bCurrentActive) {
    return aCurrentActive ? -1 : 1;
  }

  if (Boolean(a.active) !== Boolean(b.active)) {
    return a.active ? -1 : 1;
  }

  if (Boolean(a.audible) !== Boolean(b.audible)) {
    return a.audible ? -1 : 1;
  }

  if (hasGroup(a) !== hasGroup(b)) {
    return hasGroup(a) ? -1 : 1;
  }

  const aInCurrent = a.windowId === currentWindowId;
  const bInCurrent = b.windowId === currentWindowId;
  if (aInCurrent !== bInCurrent) {
    return aInCurrent ? -1 : 1;
  }

  const aIndex = Number.isFinite(a.index) ? a.index : Number.MAX_SAFE_INTEGER;
  const bIndex = Number.isFinite(b.index) ? b.index : Number.MAX_SAFE_INTEGER;
  if (aIndex !== bIndex) {
    return aIndex - bIndex;
  }

  return (a.id ?? 0) - (b.id ?? 0);
}

function analyzeExistingGroup(group, groupTabs, granularity) {
  const siteCounts = new Map();
  for (const tab of groupTabs) {
    const siteKey = extractSiteKey(getTabUrl(tab), granularity);
    if (!siteKey) continue;
    siteCounts.set(siteKey, (siteCounts.get(siteKey) || 0) + 1);
  }

  const hasActiveTab = groupTabs.some((tab) => Boolean(tab.active));
  const firstIndex = groupTabs[0]?.index ?? Number.MAX_SAFE_INTEGER;

  if (siteCounts.size === 0) {
    return {
      group,
      tabs: groupTabs,
      derivedSiteKey: null,
      isMixed: false,
      siteCounts,
      hasActiveTab,
      firstIndex,
    };
  }

  const lowerTitle = (group.title || '').trim().toLowerCase();
  const ranked = [...siteCounts.entries()].sort(([aKey, aCount], [bKey, bCount]) => {
    if (bCount !== aCount) return bCount - aCount;
    const aTitleMatch = lowerTitle === aKey.toLowerCase() || lowerTitle === getPrimarySiteLabel(aKey);
    const bTitleMatch = lowerTitle === bKey.toLowerCase() || lowerTitle === getPrimarySiteLabel(bKey);
    if (aTitleMatch !== bTitleMatch) return aTitleMatch ? -1 : 1;
    return compareByStroke(aKey, bKey);
  });

  return {
    group,
    tabs: groupTabs,
    derivedSiteKey: ranked[0][0],
    isMixed: ranked.length > 1,
    siteCounts,
    hasActiveTab,
    firstIndex,
  };
}

function comparePrimaryGroupPriority(a, b, siteKey) {
  const lowerKey = siteKey.toLowerCase();
  const aExact = (a.group.title || '').trim().toLowerCase() === lowerKey;
  const bExact = (b.group.title || '').trim().toLowerCase() === lowerKey;
  if (aExact !== bExact) return aExact ? -1 : 1;

  const aSiteCount = a.siteCounts.get(siteKey) || 0;
  const bSiteCount = b.siteCounts.get(siteKey) || 0;
  if (bSiteCount !== aSiteCount) {
    return bSiteCount - aSiteCount;
  }

  if (a.hasActiveTab !== b.hasActiveTab) {
    return a.hasActiveTab ? -1 : 1;
  }

  if (b.tabs.length !== a.tabs.length) {
    return b.tabs.length - a.tabs.length;
  }

  if (a.firstIndex !== b.firstIndex) {
    return a.firstIndex - b.firstIndex;
  }

  return a.group.id - b.group.id;
}

function findTitleMatchingExistingGroup(siteKey, existingGroupInfos, claimedGroupIds, { allowMixed = true } = {}) {
  const available = existingGroupInfos.filter(
    (info) => !claimedGroupIds.has(info.group.id) && (allowMixed || !info.isMixed)
  );
  const lowerKey = siteKey.toLowerCase();

  const exactMatches = available
    .filter((info) => (info.group.title || '').trim().toLowerCase() === lowerKey)
    .sort((a, b) => comparePrimaryGroupPriority(a, b, siteKey));
  if (exactMatches.length > 0) {
    return exactMatches[0];
  }

  const primaryLabel = getPrimarySiteLabel(siteKey);
  if (primaryLabel) {
    const labelMatches = available
      .filter((info) => (info.group.title || '').trim().toLowerCase() === primaryLabel)
      .sort((a, b) => comparePrimaryGroupPriority(a, b, siteKey));
    if (labelMatches.length > 0) {
      return labelMatches[0];
    }
  }

  return null;
}

function findContentMatchingExistingGroup(siteKey, existingGroupInfos, claimedGroupIds, { allowMixed = false } = {}) {
  const available = existingGroupInfos.filter((info) => !claimedGroupIds.has(info.group.id));

  // Homogeneous match: every web tab in this existing group belongs to siteKey
  const homogeneousMatches = available
    .filter((info) => !info.isMixed && info.derivedSiteKey === siteKey)
    .sort((a, b) => comparePrimaryGroupPriority(a, b, siteKey));
  if (homogeneousMatches.length > 0) {
    return homogeneousMatches[0];
  }

  // Only allow reusing a mixed old group in regroupAll mode (where stray tabs will be moved out!)
  if (allowMixed) {
    const mixedWithSite = available
      .filter((info) => info.isMixed && (info.siteCounts.get(siteKey) || 0) > 0)
      .sort((a, b) => comparePrimaryGroupPriority(a, b, siteKey));
    if (mixedWithSite.length > 0) {
      return mixedWithSite[0];
    }
  }

  return null;
}

function isOrderAlreadySorted(items, comparator) {
  for (let i = 1; i < items.length; i += 1) {
    if (comparator(items[i - 1], items[i]) > 0) {
      return false;
    }
  }
  return true;
}

function analyzeWindowLayout({
  win,
  survivingTabs,
  existingGroupInfos,
  selectedWindowGroupActions,
  selectedUngroupTabIds,
  options,
}) {
  const nonPinned = survivingTabs.filter((tab) => !tab.pinned);
  const pinnedCount = survivingTabs.length - nonPinned.length;

  const tabGroupAfter = new Map();
  for (const tab of nonPinned) {
    if (selectedUngroupTabIds.has(tab.id)) {
      tabGroupAfter.set(tab.id, null);
    } else if (hasGroup(tab)) {
      tabGroupAfter.set(tab.id, `existing:${tab.groupId}`);
    } else {
      tabGroupAfter.set(tab.id, null);
    }
  }

  const groupMetaAfter = new Map();
  for (const info of existingGroupInfos) {
    groupMetaAfter.set(`existing:${info.group.id}`, {
      key: `existing:${info.group.id}`,
      title: info.group.title || '',
      firstIndex: info.firstIndex,
    });
  }

  for (const action of selectedWindowGroupActions) {
    if (action.mode === 'rename' || action.mode === 'merge') {
      const key = `existing:${action.targetGroupId}`;
      const existing = groupMetaAfter.get(key);
      if (existing) {
        existing.title = action.title;
      }
      for (const tab of action.tabs) {
        tabGroupAfter.set(tab.tabId, key);
      }
    } else if (action.mode === 'create') {
      const key = `new:${action.siteKey}`;
      const firstIndex = Math.min(
        ...action.tabs.map((t) => {
          const orig = nonPinned.find((st) => st.id === t.tabId);
          return orig?.index ?? Number.MAX_SAFE_INTEGER;
        })
      );
      groupMetaAfter.set(key, {
        key,
        title: action.title,
        firstIndex,
      });
      for (const tab of action.tabs) {
        tabGroupAfter.set(tab.tabId, key);
      }
    }
  }

  const groupTabsAfter = new Map();
  const ungroupedAfter = [];

  for (const tab of nonPinned) {
    const gKey = tabGroupAfter.get(tab.id);
    if (gKey) {
      if (!groupTabsAfter.has(gKey)) {
        groupTabsAfter.set(gKey, []);
      }
      groupTabsAfter.get(gKey).push(tab);
    } else {
      ungroupedAfter.push(tab);
    }
  }

  const activeGroupsAfter = [...groupTabsAfter.keys()]
    .map((key) => {
      const meta = groupMetaAfter.get(key) || { key, title: '', firstIndex: Number.MAX_SAFE_INTEGER };
      const tabs = groupTabsAfter.get(key);
      return {
        key,
        title: meta.title,
        firstIndex: Math.min(...tabs.map((t) => t.index ?? Number.MAX_SAFE_INTEGER)),
        lastIndex: Math.max(...tabs.map((t) => t.index ?? -1)),
        tabs,
      };
    })
    .sort((a, b) => a.firstIndex - b.firstIndex);

  const lastGroupIndex =
    activeGroupsAfter.length > 0
      ? Math.max(...activeGroupsAfter.map((g) => g.lastIndex))
      : pinnedCount - 1;

  const interleavedUngroupedCount =
    activeGroupsAfter.length > 0
      ? ungroupedAfter.filter((tab) => (tab.index ?? Number.MAX_SAFE_INTEGER) < lastGroupIndex).length
      : 0;

  const needsGroupStrokeSort =
    options.sortByStroke &&
    activeGroupsAfter.length > 1 &&
    !isOrderAlreadySorted(activeGroupsAfter, (a, b) => compareByStroke(a.title, b.title));

  const needsTabStrokeSortInGroups =
    options.sortByStroke &&
    activeGroupsAfter.some((group) => group.tabs.length > 1 && !isOrderAlreadySorted(group.tabs, compareTabsByStroke));

  const needsUngroupedMove =
    (options.moveUngroupedToEnd || options.sortByStroke) && interleavedUngroupedCount > 0;

  const needsUngroupedStrokeSort =
    options.sortByStroke &&
    ungroupedAfter.length > 1 &&
    !isOrderAlreadySorted(ungroupedAfter, compareTabsByStroke);

  const needsLayoutAction =
    needsGroupStrokeSort ||
    needsTabStrokeSortInGroups ||
    needsUngroupedMove ||
    needsUngroupedStrokeSort;

  return {
    windowId: win.id,
    groupCountAfter: activeGroupsAfter.length,
    ungroupedCount: ungroupedAfter.length,
    interleavedUngroupedCount,
    needsGroupStrokeSort,
    needsTabStrokeSortInGroups,
    needsUngroupedMove,
    needsUngroupedStrokeSort,
    needsLayoutAction,
  };
}

export function buildPlan({
  windows = [],
  groups = [],
  options: rawOptions = {},
  currentWindowId = null,
  excludedCloseTabIds = new Set(),
  excludedGroupKeys = new Set(),
  excludedUngroupTabIds = new Set(),
}) {
  const options = sanitizeOptions(rawOptions);
  const existingGroupMap = new Map(groups.map((group) => [group.id, group]));
  const normalizedWindows = windows
    .filter((win) => win && Array.isArray(win.tabs))
    .map((win) => ({
      id: win.id,
      focused: Boolean(win.focused),
      tabs: [...win.tabs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)),
    }));

  const effectiveCurrentWindowId =
    currentWindowId ?? normalizedWindows.find((w) => w.focused)?.id ?? normalizedWindows[0]?.id ?? null;

  const allTabs = normalizedWindows.flatMap((win) => win.tabs);
  const skipped = {
    pinnedTabs: [],
    systemTabs: [],
    unsupportedTabs: [],
    alreadyGroupedTabs: [],
    belowThresholdTabs: [],
  };
  const systemRecordedIds = new Set();

  // Phase 1: Deduplicate
  const duplicates = [];
  const closingTabIds = new Set();

  if (options.dedupEnabled) {
    const dedupBuckets = new Map();
    for (const tab of allTabs) {
      const url = getTabUrl(tab);
      if (!url) continue;
      if (options.skipSystemTabs && isSystemUrl(url)) {
        if (!systemRecordedIds.has(tab.id)) {
          systemRecordedIds.add(tab.id);
          skipped.systemTabs.push({ tabId: tab.id, windowId: tab.windowId, title: tab.title || url, url });
        }
        continue;
      }

      const key = normalizeUrlForDedup(url, options.dedupMode);
      if (!key) continue;
      if (!dedupBuckets.has(key)) {
        dedupBuckets.set(key, []);
      }
      dedupBuckets.get(key).push(tab);
    }

    for (const [normalizedUrl, bucket] of dedupBuckets.entries()) {
      if (bucket.length < 2) continue;
      const sorted = [...bucket].sort((a, b) => compareKeepPriority(a, b, effectiveCurrentWindowId));
      const keepTab = sorted[0];
      const keepUrl = getTabUrl(keepTab);
      const keepGroupTitle = hasGroup(keepTab) ? existingGroupMap.get(keepTab.groupId)?.title || '' : '';

      for (let i = 1; i < sorted.length; i += 1) {
        const dupTab = sorted[i];
        if (dupTab.pinned) {
          continue;
        }

        const dupUrl = getTabUrl(dupTab);
        const selected = !excludedCloseTabIds.has(dupTab.id);
        duplicates.push({
          tabId: dupTab.id,
          windowId: dupTab.windowId,
          index: dupTab.index ?? 0,
          title: dupTab.title || dupUrl,
          url: dupUrl,
          normalizedUrl,
          active: Boolean(dupTab.active),
          audible: Boolean(dupTab.audible),
          groupId: hasGroup(dupTab) ? dupTab.groupId : -1,
          groupTitle: hasGroup(dupTab) ? existingGroupMap.get(dupTab.groupId)?.title || '' : '',
          selected,
          keepTab: {
            tabId: keepTab.id,
            windowId: keepTab.windowId,
            title: keepTab.title || keepUrl,
            url: keepUrl,
            pinned: Boolean(keepTab.pinned),
            active: Boolean(keepTab.active),
            groupTitle: keepGroupTitle,
          },
        });

        if (selected) {
          closingTabIds.add(dupTab.id);
        }
      }
    }

    duplicates.sort((a, b) => {
      const cmp = compareByStroke(a.title, b.title);
      if (cmp !== 0) return cmp;
      if (a.windowId !== b.windowId) return a.windowId - b.windowId;
      return a.index - b.index;
    });
  }

  // Phase 2: Categorize by website and build per-window group actions & ungroup actions
  const groupActions = [];
  const ungroupActions = [];
  const layoutByWindow = [];

  for (const win of normalizedWindows) {
    const survivingTabs = win.tabs.filter((tab) => !closingTabIds.has(tab.id));
    const survivingByGroupId = new Map();
    for (const tab of survivingTabs) {
      if (!hasGroup(tab)) continue;
      if (!survivingByGroupId.has(tab.groupId)) {
        survivingByGroupId.set(tab.groupId, []);
      }
      survivingByGroupId.get(tab.groupId).push(tab);
    }

    const existingGroupInfos = groups
      .filter((group) => group.windowId === win.id && survivingByGroupId.has(group.id))
      .map((group) => analyzeExistingGroup(group, survivingByGroupId.get(group.id), options.domainGranularity));

    const windowGroupActions = [];
    const windowUngroupActions = [];
    const windowUngroupAddedIds = new Set();

    const toTabSummary = (tab) => {
      const url = getTabUrl(tab);
      return {
        tabId: tab.id,
        windowId: tab.windowId,
        title: tab.title || url,
        url,
        active: Boolean(tab.active),
        fromGroupTitle: hasGroup(tab)
          ? existingGroupMap.get(tab.groupId)?.title || '未命名群組'
          : '',
      };
    };

    const addUngroupAction = (tab, siteKey, reason) => {
      if (windowUngroupAddedIds.has(tab.id)) return;
      windowUngroupAddedIds.add(tab.id);
      const url = getTabUrl(tab);
      windowUngroupActions.push({
        tabId: tab.id,
        windowId: tab.windowId,
        isCurrentWindow: tab.windowId === effectiveCurrentWindowId,
        title: tab.title || url,
        url,
        siteKey: siteKey || '',
        active: Boolean(tab.active),
        fromGroupId: tab.groupId,
        fromGroupTitle: existingGroupMap.get(tab.groupId)?.title || '未命名群組',
        reason,
        selected: !excludedUngroupTabIds.has(tab.id),
      });
    };

    if (options.groupEnabled) {
      const siteBuckets = new Map();
      const nonWebTabsInGroups = [];

      for (const tab of survivingTabs) {
        const url = getTabUrl(tab);
        if (tab.pinned) {
          skipped.pinnedTabs.push({ tabId: tab.id, windowId: tab.windowId, title: tab.title || url, url });
          continue;
        }

        if (options.skipSystemTabs && isSystemUrl(url)) {
          if (!systemRecordedIds.has(tab.id)) {
            systemRecordedIds.add(tab.id);
            skipped.systemTabs.push({ tabId: tab.id, windowId: tab.windowId, title: tab.title || url, url });
          }
          if (hasGroup(tab)) {
            nonWebTabsInGroups.push(tab);
          }
          continue;
        }

        const siteKey = extractSiteKey(url, options.domainGranularity);
        if (!siteKey) {
          skipped.unsupportedTabs.push({ tabId: tab.id, windowId: tab.windowId, title: tab.title || url, url });
          if (hasGroup(tab)) {
            nonWebTabsInGroups.push(tab);
          }
          continue;
        }

        if (options.existingGroupPolicy === 'ungroupedOnly' && hasGroup(tab)) {
          skipped.alreadyGroupedTabs.push({
            tabId: tab.id,
            windowId: tab.windowId,
            title: tab.title || url,
            url,
            groupTitle: existingGroupMap.get(tab.groupId)?.title || '',
          });
          continue;
        }

        if (!siteBuckets.has(siteKey)) {
          siteBuckets.set(siteKey, []);
        }
        siteBuckets.get(siteKey).push(tab);
      }

      if (options.existingGroupPolicy === 'regroupAll') {
        // Strict per-website grouping: every site with >= minGroupSize gets ONE pure group;
        // every tab of a site with < minGroupSize leaves its old group and moves below the last group.
        const eligibleSiteKeys = [];
        for (const [siteKey, bucketTabs] of siteBuckets.entries()) {
          if (bucketTabs.length >= options.minGroupSize) {
            eligibleSiteKeys.push(siteKey);
          } else {
            for (const tab of bucketTabs) {
              const url = getTabUrl(tab);
              if (hasGroup(tab)) {
                addUngroupAction(tab, siteKey, 'belowThreshold');
              }
              skipped.belowThresholdTabs.push({
                tabId: tab.id,
                windowId: tab.windowId,
                title: tab.title || url,
                url,
                siteKey,
              });
            }
          }
        }
        eligibleSiteKeys.sort(compareByStroke);

        // Two-pass group claiming among eligible sites only
        const claimedGroupIds = new Set();
        const primaryInfoBySite = new Map();

        for (const siteKey of eligibleSiteKeys) {
          const titleMatch = findTitleMatchingExistingGroup(siteKey, existingGroupInfos, claimedGroupIds, {
            allowMixed: true,
          });
          if (titleMatch) {
            claimedGroupIds.add(titleMatch.group.id);
            primaryInfoBySite.set(siteKey, titleMatch);
          }
        }
        for (const siteKey of eligibleSiteKeys) {
          if (primaryInfoBySite.has(siteKey)) continue;
          const contentMatch = findContentMatchingExistingGroup(siteKey, existingGroupInfos, claimedGroupIds, {
            allowMixed: true,
          });
          if (contentMatch) {
            claimedGroupIds.add(contentMatch.group.id);
            primaryInfoBySite.set(siteKey, contentMatch);
          }
        }

        // Remove non-web/system tabs sitting inside claimed website groups so groups stay pure
        for (const tab of nonWebTabsInGroups) {
          if (claimedGroupIds.has(tab.groupId)) {
            addUngroupAction(tab, '', 'nonWebInSiteGroup');
          }
        }

        for (const siteKey of eligibleSiteKeys) {
          const bucketTabs = siteBuckets.get(siteKey);
          const matchedInfo = primaryInfoBySite.get(siteKey) || null;
          const matchedGroup = matchedInfo?.group || null;

          const stayingTabs = matchedGroup
            ? bucketTabs.filter((tab) => tab.groupId === matchedGroup.id)
            : [];
          const tabsToMove = matchedGroup
            ? bucketTabs.filter((tab) => tab.groupId !== matchedGroup.id)
            : bucketTabs;

          const previousTitle = matchedGroup ? (matchedGroup.title || '').trim() : '';
          const shouldRename = Boolean(
            matchedGroup && options.renameExistingGroups && previousTitle !== siteKey
          );

          if (matchedGroup && tabsToMove.length === 0 && !shouldRename) {
            continue;
          }

          const targetTitle = matchedGroup
            ? shouldRename
              ? siteKey
              : matchedGroup.title || siteKey
            : siteKey;

          const mode = matchedGroup ? (tabsToMove.length > 0 ? 'merge' : 'rename') : 'create';
          const containsActiveTab = bucketTabs.some((tab) => Boolean(tab.active));
          const shouldCollapse = Boolean(options.collapseInactiveGroups && !containsActiveTab);
          const planKey = matchedGroup
            ? `${win.id}::group:${matchedGroup.id}`
            : `${win.id}::site:${siteKey}`;

          const orderedMoveTabs = options.sortByStroke
            ? [...tabsToMove].sort(compareTabsByStroke)
            : tabsToMove;
          const orderedStayingTabs = options.sortByStroke
            ? [...stayingTabs].sort(compareTabsByStroke)
            : stayingTabs;

          const sourceGroupIds = new Set(
            tabsToMove.filter((t) => hasGroup(t)).map((t) => t.groupId)
          );

          windowGroupActions.push({
            planKey,
            windowId: win.id,
            isCurrentWindow: win.id === effectiveCurrentWindowId,
            siteKey,
            mode,
            targetGroupId: matchedGroup ? matchedGroup.id : null,
            title: targetTitle,
            previousTitle: matchedGroup ? matchedGroup.title || '' : '',
            willRename: shouldRename,
            isMixedGroup: false,
            mergedDuplicateGroupCount: sourceGroupIds.size,
            color: matchedGroup ? matchedGroup.color : pickDeterministicColor(siteKey),
            existingTabCount: stayingTabs.length,
            totalTabCountAfter: stayingTabs.length + tabsToMove.length,
            shouldCollapse,
            containsActiveTab,
            selected: !excludedGroupKeys.has(planKey),
            tabs: orderedMoveTabs.map(toTabSummary),
            existingTabs: orderedStayingTabs.map(toTabSummary),
          });
        }
      } else {
        // ungroupedOnly mode: preserve existing manual mixed groups untouched;
        // only rename/consolidate homogeneous single-site groups and merge ungrouped tabs.
        const allSiteKeysSet = new Set(siteBuckets.keys());
        for (const info of existingGroupInfos) {
          if (!info.isMixed && info.derivedSiteKey) {
            allSiteKeysSet.add(info.derivedSiteKey);
          }
        }
        const allSiteKeys = [...allSiteKeysSet].sort(compareByStroke);

        const claimedGroupIds = new Set();
        const primaryInfoBySite = new Map();

        for (const siteKey of allSiteKeys) {
          const titleMatch = findTitleMatchingExistingGroup(siteKey, existingGroupInfos, claimedGroupIds, {
            allowMixed: false,
          });
          if (titleMatch) {
            claimedGroupIds.add(titleMatch.group.id);
            primaryInfoBySite.set(siteKey, titleMatch);
          }
        }

        for (const siteKey of allSiteKeys) {
          if (primaryInfoBySite.has(siteKey)) continue;
          if (!options.renameExistingGroups && !siteBuckets.has(siteKey)) continue;
          const contentMatch = findContentMatchingExistingGroup(siteKey, existingGroupInfos, claimedGroupIds, {
            allowMixed: false,
          });
          if (contentMatch) {
            claimedGroupIds.add(contentMatch.group.id);
            primaryInfoBySite.set(siteKey, contentMatch);
          }
        }

        // Consolidate duplicate homogeneous existing groups belonging to the same site/title
        const extraMovesBySite = new Map();
        const mergedDuplicateGroupIdsBySite = new Map();

        for (const info of existingGroupInfos) {
          if (claimedGroupIds.has(info.group.id)) continue;
          if (info.isMixed) continue; // Never alter or rename mixed manual groups in ungroupedOnly mode!

          const trimmedLowerTitle = (info.group.title || '').trim().toLowerCase();
          let collidingSiteKey = null;

          if (trimmedLowerTitle) {
            for (const [siteKey, primaryInfo] of primaryInfoBySite.entries()) {
              const primaryLowerTitle = (primaryInfo.group.title || '').trim().toLowerCase();
              if (
                primaryLowerTitle === trimmedLowerTitle ||
                siteKey.toLowerCase() === trimmedLowerTitle ||
                getPrimarySiteLabel(siteKey) === trimmedLowerTitle
              ) {
                collidingSiteKey = siteKey;
                break;
              }
            }
          }

          if (
            !collidingSiteKey &&
            options.renameExistingGroups &&
            info.derivedSiteKey &&
            primaryInfoBySite.has(info.derivedSiteKey)
          ) {
            collidingSiteKey = info.derivedSiteKey;
          }

          if (!collidingSiteKey) continue;

          for (const tab of info.tabs) {
            if (tab.pinned) continue;
            const tabSite = extractSiteKey(getTabUrl(tab), options.domainGranularity);
            if (tabSite && primaryInfoBySite.has(tabSite)) {
              if (!extraMovesBySite.has(tabSite)) {
                extraMovesBySite.set(tabSite, []);
              }
              extraMovesBySite.get(tabSite).push(tab);
              if (!mergedDuplicateGroupIdsBySite.has(tabSite)) {
                mergedDuplicateGroupIdsBySite.set(tabSite, new Set());
              }
              mergedDuplicateGroupIdsBySite.get(tabSite).add(info.group.id);
            } else if (!tabSite) {
              addUngroupAction(tab, '', 'nonWebInDuplicateGroup');
            }
          }
        }

        const movedOrUngroupedIds = new Set(windowUngroupAddedIds);
        for (const extraList of extraMovesBySite.values()) {
          for (const tab of extraList) {
            movedOrUngroupedIds.add(tab.id);
          }
        }
        if (movedOrUngroupedIds.size > 0) {
          skipped.alreadyGroupedTabs = skipped.alreadyGroupedTabs.filter(
            (item) => !movedOrUngroupedIds.has(item.tabId)
          );
        }

        for (const siteKey of allSiteKeys) {
          const bucketTabs = siteBuckets.get(siteKey) || [];
          const extraTabs = extraMovesBySite.get(siteKey) || [];
          const matchedInfo = primaryInfoBySite.get(siteKey) || null;
          const matchedGroup = matchedInfo?.group || null;

          const combinedMoveMap = new Map();
          for (const tab of [...bucketTabs, ...extraTabs]) {
            if (matchedGroup && tab.groupId === matchedGroup.id) continue;
            combinedMoveMap.set(tab.id, tab);
          }
          const tabsToMove = [...combinedMoveMap.values()];

          if (!matchedGroup) {
            if (bucketTabs.length === 0) continue;
            if (bucketTabs.length < options.minGroupSize) {
              for (const tab of bucketTabs) {
                const url = getTabUrl(tab);
                skipped.belowThresholdTabs.push({
                  tabId: tab.id,
                  windowId: tab.windowId,
                  title: tab.title || url,
                  url,
                  siteKey,
                });
              }
              continue;
            }
          }

          const existingGroupTabs = matchedInfo ? matchedInfo.tabs : [];
          const previousTitle = matchedGroup ? (matchedGroup.title || '').trim() : '';
          const shouldRename = Boolean(
            matchedGroup && options.renameExistingGroups && previousTitle !== siteKey
          );

          if (matchedGroup && tabsToMove.length === 0 && !shouldRename) {
            continue;
          }

          const targetTitle = matchedGroup
            ? shouldRename
              ? siteKey
              : matchedGroup.title || siteKey
            : siteKey;

          const mode = matchedGroup ? (tabsToMove.length > 0 ? 'merge' : 'rename') : 'create';
          const containsActiveTab =
            tabsToMove.some((tab) => Boolean(tab.active)) ||
            existingGroupTabs.some((tab) => Boolean(tab.active));
          const shouldCollapse = Boolean(options.collapseInactiveGroups && !containsActiveTab);
          const planKey = matchedGroup
            ? `${win.id}::group:${matchedGroup.id}`
            : `${win.id}::site:${siteKey}`;

          const orderedMoveTabs = options.sortByStroke
            ? [...tabsToMove].sort(compareTabsByStroke)
            : tabsToMove;
          const orderedExistingTabs = options.sortByStroke
            ? [...existingGroupTabs].sort(compareTabsByStroke)
            : existingGroupTabs;

          windowGroupActions.push({
            planKey,
            windowId: win.id,
            isCurrentWindow: win.id === effectiveCurrentWindowId,
            siteKey,
            mode,
            targetGroupId: matchedGroup ? matchedGroup.id : null,
            title: targetTitle,
            previousTitle: matchedGroup ? matchedGroup.title || '' : '',
            willRename: shouldRename,
            isMixedGroup: false,
            mergedDuplicateGroupCount: mergedDuplicateGroupIdsBySite.get(siteKey)?.size || 0,
            color: matchedGroup ? matchedGroup.color : pickDeterministicColor(siteKey),
            existingTabCount: existingGroupTabs.length,
            totalTabCountAfter: existingGroupTabs.length + tabsToMove.length,
            shouldCollapse,
            containsActiveTab,
            selected: !excludedGroupKeys.has(planKey),
            tabs: orderedMoveTabs.map(toTabSummary),
            existingTabs: orderedExistingTabs.map(toTabSummary),
          });
        }
      }
    }

    windowUngroupActions.sort((a, b) => {
      const groupCmp = compareByStroke(a.fromGroupTitle, b.fromGroupTitle);
      if (groupCmp !== 0) return groupCmp;
      return compareTabsByStroke(a, b);
    });

    ungroupActions.push(...windowUngroupActions);
    groupActions.push(...windowGroupActions);

    const selectedWindowGroupActions = windowGroupActions.filter((action) => action.selected);
    const selectedUngroupTabIds = new Set(
      windowUngroupActions.filter((item) => item.selected).map((item) => item.tabId)
    );

    layoutByWindow.push(
      analyzeWindowLayout({
        win,
        survivingTabs,
        existingGroupInfos,
        selectedWindowGroupActions,
        selectedUngroupTabIds,
        options,
      })
    );
  }

  groupActions.sort((a, b) => {
    if (a.isCurrentWindow !== b.isCurrentWindow) {
      return a.isCurrentWindow ? -1 : 1;
    }
    if (options.sortByStroke) {
      const cmp = compareByStroke(a.title, b.title);
      if (cmp !== 0) return cmp;
    }
    if (b.totalTabCountAfter !== a.totalTabCountAfter) {
      return b.totalTabCountAfter - a.totalTabCountAfter;
    }
    return a.siteKey.localeCompare(b.siteKey);
  });

  const selectedDuplicates = duplicates.filter((item) => item.selected);
  const selectedGroups = groupActions.filter((item) => item.selected);
  const selectedUngroups = ungroupActions.filter((item) => item.selected);
  const selectedGroupedTabCount = selectedGroups.reduce((sum, group) => sum + group.tabs.length, 0);
  const selectedRenameCount = selectedGroups.filter((group) => group.willRename).length;

  const layoutSummary = {
    windows: layoutByWindow,
    needsLayoutAction: layoutByWindow.some((w) => w.needsLayoutAction),
    needsGroupStrokeSort: layoutByWindow.some((w) => w.needsGroupStrokeSort),
    needsTabStrokeSortInGroups: layoutByWindow.some((w) => w.needsTabStrokeSortInGroups),
    needsUngroupedMove: layoutByWindow.some((w) => w.needsUngroupedMove),
    needsUngroupedStrokeSort: layoutByWindow.some((w) => w.needsUngroupedStrokeSort),
    totalInterleavedUngrouped: layoutByWindow.reduce((sum, w) => sum + w.interleavedUngroupedCount, 0),
    totalUngroupedAfter: layoutByWindow.reduce((sum, w) => sum + w.ungroupedCount, 0),
    totalGroupsAfter: layoutByWindow.reduce((sum, w) => sum + w.groupCountAfter, 0),
  };

  return {
    options,
    currentWindowId: effectiveCurrentWindowId,
    windowIds: normalizedWindows.map((win) => win.id),
    windowCount: normalizedWindows.length,
    totalTabs: allTabs.length,
    duplicates,
    groupActions,
    ungroupActions,
    ungroupTabIds: selectedUngroups.map((item) => item.tabId),
    layout: layoutSummary,
    skipped,
    summary: {
      duplicateCount: duplicates.length,
      selectedDuplicateCount: selectedDuplicates.length,
      groupActionCount: groupActions.length,
      selectedGroupActionCount: selectedGroups.length,
      ungroupActionCount: ungroupActions.length,
      selectedUngroupActionCount: selectedUngroups.length,
      selectedGroupedTabCount,
      selectedRenameCount,
      needsLayoutAction: layoutSummary.needsLayoutAction,
    },
  };
}
