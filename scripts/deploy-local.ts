import { deployTo } from './deploy.js';

deployTo('local').catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
