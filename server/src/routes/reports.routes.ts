import { Router, Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { ReportsService } from '../services/reports.service.js';

const router = Router();
const reportsService = new ReportsService();

const reportQuerySchema = z.object({
  reportType: z
    .enum(['SUMMARY', 'DONORS', 'DONATIONS', 'REQUESTS', 'INVENTORY', 'APPOINTMENTS'])
    .default('SUMMARY'),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  bloodGroup: z.string().optional(),
  status: z.string().optional(),
});

router.get(
  '/export-data',
  authenticate,
  authorize(Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  validate({ query: reportQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await reportsService.getReportExportData(req.query as any, req.user!);
      res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
