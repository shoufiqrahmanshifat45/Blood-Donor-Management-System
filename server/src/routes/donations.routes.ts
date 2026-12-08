import { Router } from 'express';
import { Role } from '@prisma/client';
import { DonationsController } from '../controllers/donations.controller.js';
import { validate } from '../middleware/validate.js';
import { authenticate, authorize } from '../middleware/auth.js';
import {
  createDonationSchema,
  updateDonationSchema,
  donationQuerySchema,
} from '../validation/donation.schema.js';
import { idParamSchema } from '../validation/donor.schema.js';

const router = Router();
const controller = new DonationsController();

// List donations (authenticated: general members see only their own, admin/staff see all)
router.get('/', authenticate, validate({ query: donationQuerySchema }), controller.getDonations);
router.get('/:id', authenticate, validate({ params: idParamSchema }), controller.getDonationById);

// Record verified donation (authorized: STAFF, ADMIN, SUPER_ADMIN, HOSPITAL_COORDINATOR)
router.post(
  '/',
  authenticate,
  authorize(Role.STAFF, Role.ADMIN, Role.SUPER_ADMIN, Role.HOSPITAL_COORDINATOR),
  validate({ body: createDonationSchema }),
  controller.createDonation
);

// Update donation status or details (authorized: STAFF, ADMIN, SUPER_ADMIN, HOSPITAL_COORDINATOR)
router.patch(
  '/:id',
  authenticate,
  authorize(Role.STAFF, Role.ADMIN, Role.SUPER_ADMIN, Role.HOSPITAL_COORDINATOR),
  validate({ params: idParamSchema, body: updateDonationSchema }),
  controller.updateDonation
);

export default router;
