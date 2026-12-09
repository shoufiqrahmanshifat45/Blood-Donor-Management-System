import { Router } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { NotificationsController } from '../controllers/notifications.controller.js';
import { validate } from '../middleware/validate.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { idParamSchema } from '../validation/donor.schema.js';

const router = Router();
const controller = new NotificationsController();

const sendDonorMessageSchema = z.object({
  donorId: z.string().trim().min(1, 'Donor ID is required'),
  title: z.string().trim().min(2, 'Subject/title is required').max(150),
  message: z.string().trim().min(2, 'Message body is required').max(1500),
  channel: z.enum(['IN_APP', 'EMAIL']).default('IN_APP'),
});

const sendRequestMessageSchema = z.object({
  bloodRequestId: z.string().trim().min(1, 'Blood Request ID is required'),
  title: z.string().trim().min(2, 'Subject/title is required').max(150),
  message: z.string().trim().min(2, 'Message body is required').max(1500),
  target: z.enum(['REQUESTER', 'ASSIGNED_DONOR', 'BOTH']).default('REQUESTER'),
});

const sendMemberOrAnnouncementSchema = z.object({
  mode: z.enum(['DIRECT_MEMBER', 'ELIGIBLE_DONOR_GROUP', 'ALL_MEMBERS']),
  recipientUserId: z.string().trim().optional(),
  bloodGroup: z.string().trim().optional(),
  district: z.string().trim().optional(),
  bloodRequestId: z.string().trim().optional(),
  appointmentId: z.string().trim().optional(),
  title: z.string().trim().min(2, 'Title is required').max(150),
  message: z.string().trim().min(2, 'Message body is required').max(1500),
  category: z.enum(['ADMIN_MESSAGE', 'SYSTEM_ANNOUNCEMENT']).optional(),
});

// Portal feeds & unread counts
router.get('/', authenticate, controller.getNotifications);
router.get('/member', authenticate, controller.getMemberNotifications);
router.get(
  '/admin',
  authenticate,
  authorize(Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  controller.getAdminNotifications
);
router.get(
  '/messages/history',
  authenticate,
  authorize(Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  controller.getMessageHistory
);
router.get('/unread-count', authenticate, controller.getUnreadCounts);

// Read state mutations
router.patch('/:id/read', authenticate, validate({ params: idParamSchema }), controller.markAsRead);
router.post('/mark-all-read', authenticate, controller.markAllAsRead);

// Admin & staff communication endpoints (private messages & targeted member alerts)
router.post(
  '/send-donor',
  authenticate,
  authorize(Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  validate({ body: sendDonorMessageSchema }),
  controller.sendDonorMessage
);

router.post(
  '/send-request',
  authenticate,
  authorize(Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  validate({ body: sendRequestMessageSchema }),
  controller.sendRequestMessage
);

router.post(
  '/send-member',
  authenticate,
  authorize(Role.SUPER_ADMIN, Role.ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR),
  validate({ body: sendMemberOrAnnouncementSchema }),
  controller.sendMemberOrAnnouncement
);

export default router;
