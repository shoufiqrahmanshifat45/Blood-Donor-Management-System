import { Router, Request, Response, NextFunction } from 'express';
import { locationsService } from '../services/locations.service.js';

const router = Router();

router.get('/summary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await locationsService.getSummary();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/divisions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await locationsService.getDivisions();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/districts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const divisionId = req.query.divisionId ? Number(req.query.divisionId) : undefined;
    const data = await locationsService.getDistricts(
      divisionId && !Number.isNaN(divisionId) ? divisionId : undefined
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/upazilas', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const districtId = req.query.districtId ? Number(req.query.districtId) : undefined;
    const data = await locationsService.getUpazilas(
      districtId && !Number.isNaN(districtId) ? districtId : undefined
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/unions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const upazilaId = Number(req.query.upazilaId);
    if (!upazilaId || Number.isNaN(upazilaId)) {
      return res.status(200).json({ success: true, data: [] });
    }
    const data = await locationsService.getUnions(upazilaId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/postcodes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const districtId = req.query.districtId ? Number(req.query.districtId) : undefined;
    const upazilaId = req.query.upazilaId ? Number(req.query.upazilaId) : undefined;
    const data = await locationsService.getPostcodes(
      districtId && !Number.isNaN(districtId) ? districtId : undefined,
      upazilaId && !Number.isNaN(upazilaId) ? upazilaId : undefined
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
