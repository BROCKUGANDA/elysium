import { deployTo } from './deploy.js';

deployTo('testnet').catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
