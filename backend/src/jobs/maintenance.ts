import { getDb } from '../database/client.js';
import { expireStalePendingCashfreeOrders } from '../services/cashfreeService.js';
import { logger } from '../utils/logger.js';

let intervalHandle: NodeJS.Timeout | null = null;

export function startMaintenanceJobs(): void {
  if (process.env.NODE_ENV === 'test' || intervalHandle) return;

  // Expire abandoned Cashfree checkout sessions every 10 minutes (never touches PAID orders)
  intervalHandle = setInterval(() => {
    if (!getDb()) return;
    void expireStalePendingCashfreeOrders()
      .then((count) => {
        if (count > 0) {
          logger.info('Expired stale pending Cashfree orders', { count });
        }
      })
      .catch((err) => {
        logger.warn('Maintenance job skipped', {
          message: err instanceof Error ? err.message : String(err),
        });
      });
  }, 10 * 60 * 1000);

  intervalHandle.unref?.();
}

export function stopMaintenanceJobs(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
