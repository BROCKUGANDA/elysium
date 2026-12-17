import type { FeatureFlag } from '@elysium/shared';
import { loadConfig } from '../config.js';
import { ElysiumHttpException } from './http.js';

export function checkFeature(flag: FeatureFlag): void {
  const config = loadConfig();
  if (!config.flags[flag]) {
    throw new ElysiumHttpException(403, 'FEATURE_DISABLED', `${flag} is disabled by feature configuration`);
  }
}
