import { Router, Request, Response } from 'express';
import { checkDatabaseConnection } from '../db/prisma.js';
import { env } from '../config/env.js';
import { notificationService } from '../services/notification.service.js';

const router = Router();

/**
 * Lightweight liveness probe (does not query PostgreSQL, avoiding Neon free-tier wakeups).
 */
router.get('/live', (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      service: 'Blood Donor Management System Backend',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    },
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

/**
 * Full health and database readiness check.
 * Returns 200 when PostgreSQL is reachable and 503 when disconnected.
 */
router.get('/', async (req: Request, res: Response) => {
  const force = req.query.force === 'true';
  const dbConnected = await checkDatabaseConnection(force);
  const emailProvider = notificationService.getProviderStatus();
  const statusCode = dbConnected ? 200 : 503;

  res.status(statusCode).json({
    success: dbConnected,
    data: {
      status: dbConnected ? 'ok' : 'degraded',
      service: 'Blood Donor Management System Backend',
      environment: env.NODE_ENV,
      database: dbConnected ? 'connected' : 'disconnected',
      emailProvider,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    },
    // Backwards compatibility top-level fields
    status: dbConnected ? 'ok' : 'degraded',
    database: dbConnected ? 'connected' : 'disconnected',
    emailProvider,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

export default router;
