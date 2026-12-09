import fs from 'node:fs';
import { ensureBaseDirs, SELECTORS_CONFIG_PATH } from '../../paths';
import type { SelectorConfig } from '../../types';
import { DEFAULT_SELECTORS } from './default-selectors';

export function loadSelectors(): SelectorConfig {
  ensureBaseDirs();
  if (!fs.existsSync(SELECTORS_CONFIG_PATH)) {
    fs.writeFileSync(
      SELECTORS_CONFIG_PATH,
      JSON.stringify(DEFAULT_SELECTORS, null, 2),
      'utf8'
    );
    return structuredClone(DEFAULT_SELECTORS);
  }

  try {
    const raw = fs.readFileSync(SELECTORS_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SelectorConfig>;
    return {
      ...DEFAULT_SELECTORS,
      ...parsed,
    };
  } catch {
    return structuredClone(DEFAULT_SELECTORS);
  }
}

export function saveSelectors(config: SelectorConfig): SelectorConfig {
  ensureBaseDirs();
  const merged: SelectorConfig = {
    ...DEFAULT_SELECTORS,
    ...config,
  };
  fs.writeFileSync(
    SELECTORS_CONFIG_PATH,
    JSON.stringify(merged, null, 2),
    'utf8'
  );
  return merged;
}

export function resetSelectors(): SelectorConfig {
  return saveSelectors(structuredClone(DEFAULT_SELECTORS));
}
