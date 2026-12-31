export const OPTIONS_VERSION = 2;

export const STORAGE_KEYS = {
  OPTIONS: 'organizerOptions',
  LAST_SNAPSHOT: 'lastActionSnapshot',
};

export const GROUP_COLORS = [
  'blue',
  'purple',
  'cyan',
  'green',
  'yellow',
  'orange',
  'pink',
  'red',
  'grey',
];

export const VIVID_GROUP_COLORS = [
  'blue',
  'purple',
  'cyan',
  'green',
  'yellow',
  'orange',
  'pink',
  'red',
];

export const GROUP_COLOR_HEX = {
  grey: '#6b7280',
  blue: '#2563eb',
  red: '#dc2626',
  yellow: '#ca8a04',
  green: '#16a34a',
  pink: '#db2777',
  purple: '#7c3aed',
  cyan: '#0891b2',
  orange: '#ea580c',
};

export const DEFAULT_OPTIONS = {
  optionsVersion: OPTIONS_VERSION,
  scope: 'currentWindow', // 'currentWindow' | 'allWindows'
  dedupEnabled: true,
  dedupMode: 'standard', // 'standard' | 'strict' | 'loose'
  skipSystemTabs: true,
  groupEnabled: true,
  domainGranularity: 'rootDomain', // 'rootDomain' | 'hostname'
  minGroupSize: 2, // 1 | 2 | 3
  existingGroupPolicy: 'regroupAll', // 'regroupAll' | 'ungroupedOnly'
  renameExistingGroups: true,
  sortByStroke: true,
  moveUngroupedToEnd: true,
  collapseInactiveGroups: true,
};

export function sanitizeOptions(raw = {}) {
  const scope = raw.scope === 'allWindows' ? 'allWindows' : 'currentWindow';
  const dedupMode = ['standard', 'strict', 'loose'].includes(raw.dedupMode)
    ? raw.dedupMode
    : DEFAULT_OPTIONS.dedupMode;
  const domainGranularity = raw.domainGranularity === 'hostname' ? 'hostname' : 'rootDomain';

  // Migrate v1 stored options (where existingGroupPolicy defaulted to ungroupedOnly) to v2 default regroupAll
  const isLegacyStored =
    raw &&
    typeof raw === 'object' &&
    Object.keys(raw).length > 0 &&
    typeof raw.optionsVersion === 'number' &&
    raw.optionsVersion < OPTIONS_VERSION;
  const isPreVersionedStorage =
    raw &&
    typeof raw === 'object' &&
    raw.optionsVersion === undefined &&
    'scope' in raw &&
    'dedupMode' in raw &&
    raw.existingGroupPolicy === 'ungroupedOnly';

  let existingGroupPolicy;
  if (isLegacyStored || isPreVersionedStorage) {
    existingGroupPolicy = DEFAULT_OPTIONS.existingGroupPolicy;
  } else if (raw.existingGroupPolicy === 'ungroupedOnly' || raw.existingGroupPolicy === 'regroupAll') {
    existingGroupPolicy = raw.existingGroupPolicy;
  } else {
    existingGroupPolicy = DEFAULT_OPTIONS.existingGroupPolicy;
  }

  const parsedMin = Number.parseInt(raw.minGroupSize, 10);
  const minGroupSize = Number.isFinite(parsedMin) && parsedMin >= 1 && parsedMin <= 10
    ? parsedMin
    : DEFAULT_OPTIONS.minGroupSize;

  return {
    optionsVersion: OPTIONS_VERSION,
    scope,
    dedupEnabled: typeof raw.dedupEnabled === 'boolean' ? raw.dedupEnabled : DEFAULT_OPTIONS.dedupEnabled,
    dedupMode,
    skipSystemTabs: typeof raw.skipSystemTabs === 'boolean' ? raw.skipSystemTabs : DEFAULT_OPTIONS.skipSystemTabs,
    groupEnabled: typeof raw.groupEnabled === 'boolean' ? raw.groupEnabled : DEFAULT_OPTIONS.groupEnabled,
    domainGranularity,
    minGroupSize,
    existingGroupPolicy,
    renameExistingGroups:
      typeof raw.renameExistingGroups === 'boolean'
        ? raw.renameExistingGroups
        : DEFAULT_OPTIONS.renameExistingGroups,
    sortByStroke: typeof raw.sortByStroke === 'boolean' ? raw.sortByStroke : DEFAULT_OPTIONS.sortByStroke,
    moveUngroupedToEnd:
      typeof raw.moveUngroupedToEnd === 'boolean'
        ? raw.moveUngroupedToEnd
        : DEFAULT_OPTIONS.moveUngroupedToEnd,
    collapseInactiveGroups:
      typeof raw.collapseInactiveGroups === 'boolean'
        ? raw.collapseInactiveGroups
        : DEFAULT_OPTIONS.collapseInactiveGroups,
  };
}
