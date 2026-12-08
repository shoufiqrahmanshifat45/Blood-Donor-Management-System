import { Role, NotificationType } from '@prisma/client';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '../utils/errors.js';
import { AuthenticatedUser } from '../types/express.js';
import { notificationService } from './notification.service.js';

const ADMIN_STAFF_ROLES: Role[] = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.STAFF,
  Role.HOSPITAL_COORDINATOR,
];

export class NotificationsService {
  async getNotifications(
    currentUser: AuthenticatedUser,
    filters?: { donorId?: string; bloodRequestId?: string }
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const isStaffOrAdmin = ADMIN_STAFF_ROLES.includes(currentUser.role);
    const where: any = {};

    if (!isStaffOrAdmin) {
      where.OR = [
        { userId: currentUser.id },
        { userId: null, donorId: null, bloodRequestId: null },
      ];
    } else {
      if (filters?.donorId) where.donorId = filters.donorId;
      if (filters?.bloodRequestId) where.bloodRequestId = filters.bloodRequestId;
    }

    const records = await prisma.notification.findMany({
      where,
      take: 50,
      orderBy: { createdAt: 'desc' },
    });

    const unreadCount = records.filter((n) => !n.isRead).length;

    return {
      notifications: records.map((n) => ({
        id: n.id,
        userId: n.userId,
        senderId: n.senderId,
        donorId: n.donorId,
        bloodRequestId: n.bloodRequestId,
        channel: n.channel,
        deliveryStatus: n.deliveryStatus,
        recipientLabel: n.recipientLabel,
        title: n.title,
        message: n.message,
        type: n.type,
        isRead: n.isRead,
        relatedEntityId: n.relatedEntityId,
        relatedEntityType: n.relatedEntityType,
        createdAt: n.createdAt.toISOString(),
      })),
      unreadCount,
    };
  }

  async markAsRead(id: string, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const existing = await prisma.notification.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Notification with ID ${id} not found.`);
    }

    const isStaffOrAdmin = ADMIN_STAFF_ROLES.includes(currentUser.role);
    const isRecipient = existing.userId === currentUser.id;
    const isPublicBroadcast =
      existing.userId === null && existing.donorId === null && existing.bloodRequestId === null;

    if (!isStaffOrAdmin && !isRecipient && !isPublicBroadcast) {
      throw new ForbiddenError('You do not have permission to update this notification.');
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });

    return {
      id: updated.id,
      isRead: updated.isRead,
    };
  }

  async markAllAsRead(currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const isStaffOrAdmin = ADMIN_STAFF_ROLES.includes(currentUser.role);
    const where: any = { isRead: false };
    if (!isStaffOrAdmin) {
      where.OR = [
        { userId: currentUser.id },
        { userId: null, donorId: null, bloodRequestId: null },
      ];
    }

    await prisma.notification.updateMany({
      where,
      data: { isRead: true },
    });

    return { message: 'All notifications marked as read.' };
  }

  async sendDonorMessage(
    dto: { donorId: string; title: string; message: string; channel?: 'IN_APP' | 'EMAIL' },
    currentUser: AuthenticatedUser
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const donor = await prisma.donor.findUnique({
      where: { id: dto.donorId },
    });
    if (!donor || donor.isDeleted) {
      throw new NotFoundError(`Donor with ID ${dto.donorId} not found.`);
    }

    const requestedChannel = dto.channel || 'IN_APP';
    let deliveryStatus = donor.userId ? 'DELIVERED_IN_APP' : 'STORED_IN_APP_ONLY';
    let deliveryNote = donor.userId
      ? 'Notification delivered to donor member portal.'
      : 'Donor has no linked portal user account; message saved in admin communication history.';

    if (requestedChannel === 'EMAIL') {
      if (!donor.email) {
        deliveryStatus = 'NO_EMAIL_ON_FILE';
        deliveryNote = 'No donor email address on file; message saved in RedPulse notification log only.';
      } else {
        const emailResult = await notificationService.sendDirectEmail(
          donor.email,
          dto.title.trim(),
          dto.message.trim()
        );
        deliveryStatus = emailResult.delivered ? 'DELIVERED_EMAIL' : 'EMAIL_NOT_CONFIGURED_STORED';
        deliveryNote = emailResult.message;
      }
    }

    const created = await prisma.notification.create({
      data: {
        userId: donor.userId || null,
        senderId: currentUser.id,
        donorId: donor.id,
        channel: requestedChannel,
        deliveryStatus,
        recipientLabel: `${donor.name} (${donor.bloodGroup.replace('_POS', '+').replace('_NEG', '-')})`,
        title: dto.title.trim(),
        message: dto.message.trim(),
        type: NotificationType.DONOR_MESSAGE,
        relatedEntityId: donor.id,
        relatedEntityType: 'Donor',
      },
    });

    return {
      notification: {
        id: created.id,
        userId: created.userId,
        senderId: created.senderId,
        donorId: created.donorId,
        channel: created.channel,
        deliveryStatus: created.deliveryStatus,
        recipientLabel: created.recipientLabel,
        title: created.title,
        message: created.message,
        type: created.type,
        isRead: created.isRead,
        createdAt: created.createdAt.toISOString(),
      },
      deliveryNote,
    };
  }

  async sendBloodRequestMessage(
    dto: {
      bloodRequestId: string;
      title: string;
      message: string;
      target?: 'REQUESTER' | 'ASSIGNED_DONOR' | 'BOTH';
    },
    currentUser: AuthenticatedUser
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const requestRecord = await prisma.bloodRequest.findUnique({
      where: { id: dto.bloodRequestId },
      include: {
        assignedDonor: {
          select: { id: true, name: true, userId: true },
        },
        requester: {
          select: { id: true, name: true },
        },
      },
    });
    if (!requestRecord) {
      throw new NotFoundError(`Blood request with ID ${dto.bloodRequestId} not found.`);
    }

    const target = dto.target || 'REQUESTER';
    const recipients: Array<{ userId: string | null; donorId: string | null; label: string }> = [];

    if ((target === 'REQUESTER' || target === 'BOTH') && requestRecord.requesterId) {
      recipients.push({
        userId: requestRecord.requesterId,
        donorId: null,
        label: `Requester · ${requestRecord.patientName} (${requestRecord.hospital})`,
      });
    }
    if ((target === 'ASSIGNED_DONOR' || target === 'BOTH') && requestRecord.assignedDonor) {
      recipients.push({
        userId: requestRecord.assignedDonor.userId || null,
        donorId: requestRecord.assignedDonor.id,
        label: `Assigned Donor · ${requestRecord.assignedDonor.name}`,
      });
    }

    if (recipients.length === 0) {
      recipients.push({
        userId: null,
        donorId: null,
        label: `Request Log · ${requestRecord.patientName} (${requestRecord.hospital})`,
      });
    }

    const createdRecords = await prisma.$transaction(
      recipients.map((rec) =>
        prisma.notification.create({
          data: {
            userId: rec.userId,
            senderId: currentUser.id,
            donorId: rec.donorId,
            bloodRequestId: requestRecord.id,
            channel: 'IN_APP',
            deliveryStatus: rec.userId ? 'DELIVERED_IN_APP' : 'STORED_IN_APP_ONLY',
            recipientLabel: rec.label,
            title: dto.title.trim(),
            message: dto.message.trim(),
            type: NotificationType.REQUEST_MESSAGE,
            relatedEntityId: requestRecord.id,
            relatedEntityType: 'BloodRequest',
          },
        })
      )
    );

    const anyDeliveredToUser = createdRecords.some((r) => r.userId !== null);
    return {
      notifications: createdRecords.map((n) => ({
        id: n.id,
        userId: n.userId,
        senderId: n.senderId,
        donorId: n.donorId,
        bloodRequestId: n.bloodRequestId,
        channel: n.channel,
        deliveryStatus: n.deliveryStatus,
        recipientLabel: n.recipientLabel,
        title: n.title,
        message: n.message,
        type: n.type,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      })),
      deliveryNote: anyDeliveredToUser
        ? 'Message recorded and delivered in-app to the linked recipient portal.'
        : 'Message saved in blood request communication log (no portal user account linked to recipient).',
    };
  }
}