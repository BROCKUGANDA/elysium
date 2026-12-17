import 'reflect-metadata';
import { startWorker } from './worker-bootstrap.js';

startWorker().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
