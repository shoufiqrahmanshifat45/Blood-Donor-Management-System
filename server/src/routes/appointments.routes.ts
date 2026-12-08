import { Router } from 'express';
import { Role } from '@prisma/client';
import { AppointmentsController } from '../controllers/appointments.controller.js';
import { validate } from '../middleware/validate.js';
import { authenticate, authorize, optionalAuthenticate } from '../middleware/auth.js';
import {
  createAppointmentSchema,
  updateAppointmentSchema,
  updateAppointmentStatusSchema,
  appointmentQuerySchema,
} from '../validation/appointment.schema.js';
import { idParamSchema } from '../validation/donor.schema.js';

const router = Router();
const controller = new AppointmentsController();

// Listing & detail endpoints (strictly authenticated; members see only their own, admin/staff see all)
router.get('/', authenticate, validate({ query: appointmentQuerySchema }), controller.getAppointments);
router.get('/:id', authenticate, validate({ params: idParamSchema }), controller.getAppointmentById);

// Booking appointment
router.post('/', optionalAuthenticate, validate({ body: createAppointmentSchema }), controller.createAppointment);

// Full appointment update/reschedule (Admin/Staff/Coordinator only)
router.patch(
  '/:id',
  authenticate,
  authorize(Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  validate({ params: idParamSchema, body: updateAppointmentSchema }),
  controller.updateAppointment
);

// Status updates (Admin/Staff/Coordinator, or donor cancelling own appointment checked in service)
router.patch(
  '/:id/status',
  authenticate,
  validate({ params: idParamSchema, body: updateAppointmentStatusSchema }),
  controller.updateAppointmentStatus
);

router.delete(
  '/:id',
  authenticate,
  authorize(Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  validate({ params: idParamSchema }),
  controller.deleteAppointment
);

export default router;
