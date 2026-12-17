import 'reflect-metadata';
import { startWorker } from '@elysium/api/worker-bootstrap';

startWorker().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
