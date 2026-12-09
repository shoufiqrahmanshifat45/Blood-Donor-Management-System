import {
  DonorStatus,
  NotificationAudience,
  NotificationCategory,
  NotificationType,
  Role,
} from '@prisma/client';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '../utils/errors.js';
import { AuthenticatedUser } from '../types/express.js';
import { notificationService } from './notification.service.js';
import {
  BLOOD_COMPATIBILITY_CAN_RECEIVE_FROM,
  fromPrismaBloodGroup,
  toPrismaBloodGroup,
} from '../types/shared.js';

const ADMIN_STAFF_ROLES: Role[] = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.STAFF,
  Role.HOSPITAL_COORDINATOR,
];

function serializeNotification(n: any, overrideReadAt?: Date | null) {
  const effectiveIsRead = overrideReadAt !== undefined ? Boolean(overrideReadAt) : Boolean(n.isRead);
  const effectiveReadAt =
    overrideReadAt !== undefined ? overrideReadAt : n.readAt || null;

  return {
    id: n.id,
    userId: n.userId,
    senderId: n.senderId,
    donorId: n.donorId,
    bloodRequestId: n.bloodRequestId,
    appointmentId: n.appointmentId,
    audience: n.audience,
    category: n.category,
    targetRole: n.targetRole,
    channel: n.channel,
    deliveryStatus: n.deliveryStatus,
    recipientLabel: n.recipientLabel,
    title: n.title,
    message: n.message,
    type: n.type,
    isRead: effectiveIsRead,
    readAt: effectiveReadAt ? effectiveReadAt.toISOString() : null,
    metadata: n.metadata || null,
    relatedEntityId: n.relatedEntityId,
    relatedEntityType: n.relatedEntityType,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt ? n.updatedAt.toISOString() : n.createdAt.toISOString(),
  };
}

export class NotificationsService {
  /**
   * Member Portal Notification Center feed:
   * Strictly returns notifications addressed directly to the authenticated member (audience = MEMBER, userId = currentUser.id)
   * OR system-wide member announcements (audience = ALL_MEMBERS), with independent per-user read state.
   */
  async getMemberNotifications(
    currentUser: AuthenticatedUser,
    filters?: { category?: string; status?: 'all' | 'unread' | 'read'; limit?: number }
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const where: any = {
      OR: [
        { audience: NotificationAudience.MEMBER, userId: currentUser.id },
        { audience: NotificationAudience.ALL_MEMBERS },
      ],
    };

    if (filters?.category && filters.category !== 'ALL') {
      where.category = filters.category as NotificationCategory;
    }

    const records = await prisma.notification.findMany({
      where,
      take: filters?.limit || 60,
      orderBy: { createdAt: 'desc' },
      include: {
        readStates: {
          where: { userId: currentUser.id },
          select: { readAt: true },
        },
      },
    });

    const mapped = records.map((n) => {
      if (n.audience === NotificationAudience.ALL_MEMBERS) {
        const rs = n.readStates?.[0] || null;
        return serializeNotification(n, rs ? rs.readAt : null);
      }
      return serializeNotification(n);
    });

    const unreadCount = mapped.filter((m) => !m.isRead).length;
    const filtered =
      filters?.status === 'unread'
        ? mapped.filter((m) => !m.isRead)
        : filters?.status === 'read'
        ? mapped.filter((m) => m.isRead)
        : mapped;

    return { notifications: filtered, unreadCount };
  }

  /**
   * Admin Portal Operational Notification Center feed:
   * Strictly returns ADMIN operational notifications (excludes private admin-to-member messages & member-only feeds),
   * scoped to the authenticated admin's user account and role.
   */
  async getAdminNotifications(
    currentUser: AuthenticatedUser,
    filters?: { category?: string; status?: 'all' | 'unread' | 'read'; limit?: number }
  ) {
    if (!ADMIN_STAFF_ROLES.includes(currentUser.role)) {
      throw new ForbiddenError('Insufficient permissions for Admin operational notifications.');
    }

    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const roleConditions: any[] = [
      { targetRole: null },
      { targetRole: currentUser.role },
    ];
    if (currentUser.role === Role.SUPER_ADMIN) {
      roleConditions.push({ targetRole: Role.ADMIN });
    }

    const where: any = {
      audience: NotificationAudience.ADMIN,
      category: {
        not: NotificationCategory.ADMIN_MESSAGE,
        ...(filters?.category && filters.category !== 'ALL'
          ? { equals: filters.category as NotificationCategory }
          : {}),
      },
      AND: [
        { OR: [{ userId: currentUser.id }, { userId: null }] },
        { OR: roleConditions },
      ],
    };

    const records = await prisma.notification.findMany({
      where,
      take: filters?.limit || 60,
      orderBy: { createdAt: 'desc' },
      include: {
        readStates: {
          where: { userId: currentUser.id },
          select: { readAt: true },
        },
      },
    });

    const mapped = records.map((n) => {
      if (n.userId === null) {
        const rs = n.readStates?.[0] || null;
        return serializeNotification(n, rs ? rs.readAt : null);
      }
      return serializeNotification(n);
    });

    const unreadCount = mapped.filter((m) => !m.isRead).length;
    const filtered =
      filters?.status === 'unread'
        ? mapped.filter((m) => !m.isRead)
        : filters?.status === 'read'
        ? mapped.filter((m) => m.isRead)
        : mapped;

    return { notifications: filtered, unreadCount };
  }

  /**
   * Backwards-compatible unified entrypoint that respects scope & role cleanly.
   */
  async getNotifications(
    currentUser: AuthenticatedUser,
    filters?: {
      scope?: 'admin' | 'member';
      category?: string;
      status?: 'all' | 'unread' | 'read';
      donorId?: string;
      bloodRequestId?: string;
    }
  ) {
    if (filters?.donorId || filters?.bloodRequestId) {
      return this.getMessageHistory(currentUser, {
        donorId: filters.donorId,
        bloodRequestId: filters.bloodRequestId,
      });
    }

    const requestedScope =
      filters?.scope ||
      (ADMIN_STAFF_ROLES.includes(currentUser.role) ? 'admin' : 'member');

    if (requestedScope === 'admin') {
      if (!ADMIN_STAFF_ROLES.includes(currentUser.role)) {
        throw new ForbiddenError('Access denied to Admin notifications.');
      }
      return this.getAdminNotifications(currentUser, filters);
    }

    return this.getMemberNotifications(currentUser, filters);
  }

  /**
   * Separate Admin-to-Member private messaging / announcement log (NOT shown in Admin operational bell).
   */
  async getMessageHistory(
    currentUser: AuthenticatedUser,
    filters?: { donorId?: string; bloodRequestId?: string; userId?: string }
  ) {
    if (!ADMIN_STAFF_ROLES.includes(currentUser.role)) {
      throw new ForbiddenError('Only administrators or coordinators can view outbound communication history.');
    }

    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const where: any = {
      OR: [
        { category: NotificationCategory.ADMIN_MESSAGE },
        { audience: NotificationAudience.ALL_MEMBERS },
      ],
      ...(filters?.donorId ? { donorId: filters.donorId } : {}),
      ...(filters?.bloodRequestId ? { bloodRequestId: filters.bloodRequestId } : {}),
      ...(filters?.userId ? { userId: filters.userId } : {}),
    };

    const records = await prisma.notification.findMany({
      where,
      take: 50,
      orderBy: { createdAt: 'desc' },
    });

    return {
      notifications: records.map((n) => serializeNotification(n)),
      unreadCount: records.filter((n) => !n.isRead).length,
    };
  }

  async getUnreadCounts(currentUser: AuthenticatedUser) {
    const memberRes = await this.getMemberNotifications(currentUser);
    let adminUnread = 0;
    if (ADMIN_STAFF_ROLES.includes(currentUser.role)) {
      const adminRes = await this.getAdminNotifications(currentUser);
      adminUnread = adminRes.unreadCount;
    }
    return {
      memberUnreadCount: memberRes.unreadCount,
      adminUnreadCount: adminUnread,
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

    const now = new Date();

    if (existing.audience === NotificationAudience.ALL_MEMBERS) {
      await prisma.notificationReadState.upsert({
        where: {
          notificationId_userId: { notificationId: id, userId: currentUser.id },
        },
        update: { readAt: now },
        create: { notificationId: id, userId: currentUser.id, readAt: now },
      });
      return { id, isRead: true, readAt: now.toISOString() };
    }

    if (existing.audience === NotificationAudience.ADMIN) {
      if (!ADMIN_STAFF_ROLES.includes(currentUser.role)) {
        throw new ForbiddenError('You do not have permission to update Admin notifications.');
      }
      if (existing.userId && existing.userId !== currentUser.id) {
        throw new ForbiddenError('You can only mark your own Admin notifications as read.');
      }
      if (existing.userId === null) {
        await prisma.notificationReadState.upsert({
          where: {
            notificationId_userId: { notificationId: id, userId: currentUser.id },
          },
          update: { readAt: now },
          create: { notificationId: id, userId: currentUser.id, readAt: now },
        });
        return { id, isRead: true, readAt: now.toISOString() };
      }
    }

    if (existing.audience === NotificationAudience.MEMBER) {
      if (existing.userId !== currentUser.id) {
        throw new ForbiddenError('You do not have permission to read or modify another member’s notification.');
      }
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true, readAt: existing.readAt || now },
    });

    return {
      id: updated.id,
      isRead: updated.isRead,
      readAt: updated.readAt ? updated.readAt.toISOString() : now.toISOString(),
    };
  }

  async markAllAsRead(currentUser: AuthenticatedUser, scope?: 'admin' | 'member') {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const now = new Date();
    const targetScope =
      scope || (ADMIN_STAFF_ROLES.includes(currentUser.role) ? 'admin' : 'member');

    if (targetScope === 'admin') {
      if (!ADMIN_STAFF_ROLES.includes(currentUser.role)) {
        throw new ForbiddenError('Insufficient permissions for Admin notifications.');
      }
      await prisma.notification.updateMany({
        where: {
          audience: NotificationAudience.ADMIN,
          userId: currentUser.id,
          isRead: false,
        },
        data: { isRead: true, readAt: now },
      });

      const sharedAdmin = await prisma.notification.findMany({
        where: { audience: NotificationAudience.ADMIN, userId: null },
        select: { id: true },
      });
      if (sharedAdmin.length > 0) {
        await prisma.notificationReadState.createMany({
          data: sharedAdmin.map((n) => ({
            notificationId: n.id,
            userId: currentUser.id,
            readAt: now,
          })),
          skipDuplicates: true,
        });
      }
      return { message: 'All Admin operational notifications marked as read.' };
    }

    // Member scope
    await prisma.notification.updateMany({
      where: {
        audience: NotificationAudience.MEMBER,
        userId: currentUser.id,
        isRead: false,
      },
      data: { isRead: true, readAt: now },
    });

    const announcements = await prisma.notification.findMany({
      where: { audience: NotificationAudience.ALL_MEMBERS },
      select: { id: true },
    });
    if (announcements.length > 0) {
      await prisma.notificationReadState.createMany({
        data: announcements.map((n) => ({
          notificationId: n.id,
          userId: currentUser.id,
          readAt: now,
        })),
        skipDuplicates: true,
      });
    }

    return { message: 'All member notifications marked as read.' };
  }

  // ==============================================================
  // Admin-to-Member Messaging & Announcements (Strictly audience = MEMBER / ALL_MEMBERS)
  // ==============================================================

  async sendDonorMessage(
    dto: { donorId: string; title: string; message: string; channel?: 'IN_APP' | 'EMAIL' },
    currentUser: AuthenticatedUser
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const donor = await prisma.donor.findUnique({ where: { id: dto.donorId } });
    if (!donor || donor.isDeleted) {
      throw new NotFoundError(`Donor with ID ${dto.donorId} not found.`);
    }

    const requestedChannel = dto.channel || 'IN_APP';
    let deliveryStatus = donor.userId ? 'DELIVERED_IN_APP' : 'STORED_IN_APP_ONLY';
    let deliveryNote = donor.userId
      ? 'Message delivered directly to donor Member Portal Notification Center.'
      : 'Donor has no linked Member account; message saved in communication history.';

    if (requestedChannel === 'EMAIL') {
      if (!donor.email) {
        deliveryStatus = 'NO_EMAIL_ON_FILE';
        deliveryNote = 'No donor email address on file; saved in-app only.';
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
        audience: NotificationAudience.MEMBER,
        category: NotificationCategory.ADMIN_MESSAGE,
        channel: requestedChannel,
        deliveryStatus,
        recipientLabel: `${donor.name} (${fromPrismaBloodGroup(donor.bloodGroup)})`,
        title: dto.title.trim(),
        message: dto.message.trim(),
        type: NotificationType.DONOR_MESSAGE,
        relatedEntityId: donor.id,
        relatedEntityType: 'Donor',
      },
    });

    return {
      notification: serializeNotification(created),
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
        assignedDonor: { select: { id: true, name: true, userId: true } },
        requester: { select: { id: true, name: true } },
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
            audience: NotificationAudience.MEMBER,
            category: NotificationCategory.ADMIN_MESSAGE,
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
      notifications: createdRecords.map((n) => serializeNotification(n)),
      deliveryNote: anyDeliveredToUser
        ? 'Message delivered in-app to the linked Member Portal Notification Center.'
        : 'Message saved in communication history (no portal user account linked to recipient).',
    };
  }

  /**
   * General Admin-to-Member message, targeted donor announcement, or system announcement.
   */
  async sendMemberOrAnnouncement(
    dto: {
      mode: 'DIRECT_MEMBER' | 'ELIGIBLE_DONOR_GROUP' | 'ALL_MEMBERS';
      recipientUserId?: string;
      bloodGroup?: string;
      district?: string;
      bloodRequestId?: string;
      appointmentId?: string;
      title: string;
      message: string;
      category?: 'ADMIN_MESSAGE' | 'SYSTEM_ANNOUNCEMENT';
    },
    currentUser: AuthenticatedUser
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    if (dto.mode === 'ALL_MEMBERS') {
      if (currentUser.role !== Role.SUPER_ADMIN && currentUser.role !== Role.ADMIN) {
        throw new ForbiddenError('Only Administrators can broadcast system-wide member announcements.');
      }
      const created = await prisma.notification.create({
        data: {
          userId: null,
          senderId: currentUser.id,
          bloodRequestId: dto.bloodRequestId || null,
          appointmentId: dto.appointmentId || null,
          audience: NotificationAudience.ALL_MEMBERS,
          category: NotificationCategory.SYSTEM_ANNOUNCEMENT,
          channel: 'IN_APP',
          deliveryStatus: 'PUBLISHED_ALL_MEMBERS',
          recipientLabel: 'All Active Members',
          title: dto.title.trim(),
          message: dto.message.trim(),
          type: NotificationType.INFO,
          relatedEntityId: dto.bloodRequestId || dto.appointmentId || null,
          relatedEntityType: dto.bloodRequestId
            ? 'BloodRequest'
            : dto.appointmentId
            ? 'Appointment'
            : 'SystemAnnouncement',
        },
      });
      return {
        count: 1,
        notifications: [serializeNotification(created)],
        deliveryNote: 'System announcement published to all Member Notification Centers.',
      };
    }

    if (dto.mode === 'DIRECT_MEMBER') {
      if (!dto.recipientUserId) {
        throw new NotFoundError('Recipient user ID is required.');
      }
      const recipient = await prisma.user.findUnique({
        where: { id: dto.recipientUserId },
        select: { id: true, name: true, isActive: true },
      });
      if (!recipient || !recipient.isActive) {
        throw new NotFoundError('Recipient member account not found or inactive.');
      }
      const created = await prisma.notification.create({
        data: {
          userId: recipient.id,
          senderId: currentUser.id,
          bloodRequestId: dto.bloodRequestId || null,
          appointmentId: dto.appointmentId || null,
          audience: NotificationAudience.MEMBER,
          category: NotificationCategory.ADMIN_MESSAGE,
          channel: 'IN_APP',
          deliveryStatus: 'DELIVERED_IN_APP',
          recipientLabel: recipient.name,
          title: dto.title.trim(),
          message: dto.message.trim(),
          type: NotificationType.DONOR_MESSAGE,
          relatedEntityId: dto.bloodRequestId || dto.appointmentId || null,
          relatedEntityType: dto.bloodRequestId
            ? 'BloodRequest'
            : dto.appointmentId
            ? 'Appointment'
            : 'AdminMessage',
        },
      });
      return {
        count: 1,
        notifications: [serializeNotification(created)],
        deliveryNote: `Private message delivered to ${recipient.name}.`,
      };
    }

    // ELIGIBLE_DONOR_GROUP targeted announcement (restricted to Admin/Staff/Coordinator)
    const donorWhere: any = {
      isDeleted: false,
      isAvailable: true,
      status: DonorStatus.ELIGIBLE,
      userId: { not: null },
      user: { isActive: true },
      ...(dto.bloodGroup && dto.bloodGroup !== 'ALL'
        ? { bloodGroup: toPrismaBloodGroup(dto.bloodGroup) }
        : {}),
      ...(dto.district && dto.district !== 'ALL'
        ? { district: { contains: dto.district, mode: 'insensitive' } }
        : {}),
    };
    const matchingDonors = await prisma.donor.findMany({
      where: donorWhere,
      take: 100,
      select: { id: true, userId: true, name: true },
    });

    if (matchingDonors.length === 0) {
      return {
        count: 0,
        notifications: [],
        deliveryNote: 'No eligible active members matched the selected blood group/district criteria.',
      };
    }

    const created = await prisma.$transaction(
      matchingDonors.map((d) =>
        prisma.notification.create({
          data: {
            userId: d.userId!,
            senderId: currentUser.id,
            donorId: d.id,
            bloodRequestId: dto.bloodRequestId || null,
            audience: NotificationAudience.MEMBER,
            category:
              dto.category === 'SYSTEM_ANNOUNCEMENT'
                ? NotificationCategory.SYSTEM_ANNOUNCEMENT
                : NotificationCategory.DONOR_OPPORTUNITY,
            channel: 'IN_APP',
            deliveryStatus: 'DELIVERED_IN_APP',
            recipientLabel: d.name,
            title: dto.title.trim(),
            message: dto.message.trim(),
            type: NotificationType.DONOR_MESSAGE,
            relatedEntityId: dto.bloodRequestId || d.id,
            relatedEntityType: dto.bloodRequestId ? 'BloodRequest' : 'Donor',
          },
        })
      )
    );

    return {
      count: created.length,
      notifications: created.map((n) => serializeNotification(n)),
      deliveryNote: `Targeted message delivered to ${created.length} eligible donor member(s).`,
    };
  }

  // ==============================================================
  // Automatic Event Trigger Helpers (Safe, Idempotent, Non-blocking)
  // ==============================================================

  async notifyAdminsOperational(params: {
    title: string;
    message: string;
    category: NotificationCategory;
    type?: NotificationType;
    eventKey: string;
    targetRole?: Role | null;
    donorId?: string | null;
    bloodRequestId?: string | null;
    appointmentId?: string | null;
    relatedEntityType?: string | null;
    relatedEntityId?: string | null;
    metadata?: Record<string, any> | null;
  }) {
    try {
      const rolesFilter: Role[] = params.targetRole
        ? params.targetRole === Role.ADMIN
          ? [Role.SUPER_ADMIN, Role.ADMIN]
          : [params.targetRole]
        : ADMIN_STAFF_ROLES;

      const admins = await prisma.user.findMany({
        where: { isActive: true, role: { in: rolesFilter } },
        select: { id: true },
      });
      if (admins.length === 0) return;

      await prisma.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          audience: NotificationAudience.ADMIN,
          category: params.category,
          targetRole: params.targetRole || null,
          channel: 'IN_APP',
          deliveryStatus: 'DELIVERED_IN_APP',
          title: params.title,
          message: params.message,
          type: params.type || NotificationType.INFO,
          donorId: params.donorId || null,
          bloodRequestId: params.bloodRequestId || null,
          appointmentId: params.appointmentId || null,
          relatedEntityId: params.relatedEntityId || null,
          relatedEntityType: params.relatedEntityType || null,
          metadata: params.metadata || undefined,
          eventKey: `${params.eventKey}:admin:${admin.id}`,
        })),
        skipDuplicates: true,
      });
    } catch (err) {
      console.warn('⚠️ Failed to emit Admin operational notification:', (err as Error).message);
    }
  }

  async notifyMemberUser(params: {
    userId: string;
    title: string;
    message: string;
    category: NotificationCategory;
    type?: NotificationType;
    eventKey: string;
    donorId?: string | null;
    bloodRequestId?: string | null;
    appointmentId?: string | null;
    relatedEntityType?: string | null;
    relatedEntityId?: string | null;
    metadata?: Record<string, any> | null;
  }) {
    try {
      if (!params.userId) return;
      await prisma.notification.createMany({
        data: [
          {
            userId: params.userId,
            audience: NotificationAudience.MEMBER,
            category: params.category,
            channel: 'IN_APP',
            deliveryStatus: 'DELIVERED_IN_APP',
            title: params.title,
            message: params.message,
            type: params.type || NotificationType.INFO,
            donorId: params.donorId || null,
            bloodRequestId: params.bloodRequestId || null,
            appointmentId: params.appointmentId || null,
            relatedEntityId: params.relatedEntityId || null,
            relatedEntityType: params.relatedEntityType || null,
            metadata: params.metadata || undefined,
            eventKey: `${params.eventKey}:member:${params.userId}`,
          },
        ],
        skipDuplicates: true,
      });
    } catch (err) {
      console.warn('⚠️ Failed to emit Member notification:', (err as Error).message);
    }
  }

  /**
   * Targeted notification delivery for Emergency & Active Blood Requests:
   * - Uses existing BLOOD_COMPATIBILITY_CAN_RECEIVE_FROM matrix
   * - Respects donor eligibility, availability, cooldown (nextEligibleDate), and active account status
   * - Matches location (district/thana found in hospital string) when specified
   * - Excludes the requester themselves and never exposes private PII
   */
  async notifyMatchingDonorsForRequest(bloodRequest: {
    id: string;
    bloodGroup: any;
    units: number;
    hospital: string;
    urgency: any;
    requesterId?: string | null;
  }) {
    try {
      const recipientGroup = fromPrismaBloodGroup(bloodRequest.bloodGroup);
      const compatibleGroups = BLOOD_COMPATIBILITY_CAN_RECEIVE_FROM[recipientGroup] || [recipientGroup];
      const compatiblePrismaGroups = compatibleGroups.map((g) => toPrismaBloodGroup(g));
      const now = new Date();

      const candidateDonors = await prisma.donor.findMany({
        where: {
          isDeleted: false,
          isAvailable: true,
          status: DonorStatus.ELIGIBLE,
          bloodGroup: { in: compatiblePrismaGroups },
          userId: {
            not: null,
            ...(bloodRequest.requesterId ? { notIn: [bloodRequest.requesterId] } : {}),
          },
          user: {
            is: {
              isActive: true,
              role: { notIn: [Role.ADMIN, Role.SUPER_ADMIN] },
            },
          },
          OR: [{ nextEligibleDate: null }, { nextEligibleDate: { lte: now } }],
        },
        select: {
          id: true,
          userId: true,
          district: true,
          thana: true,
          bloodGroup: true,
          readyForEmergency: true,
        },
      });

      if (candidateDonors.length === 0) return;

      const hospitalLower = (bloodRequest.hospital || '').toLowerCase();
      // Filter by district/upazila match when donor's district or thana appears in hospital location, or check if ANY donor matches location
      const locationMatches = candidateDonors.filter((d) => {
        const dist = (d.district || '').trim().toLowerCase();
        const thana = (d.thana || '').trim().toLowerCase();
        return (dist && hospitalLower.includes(dist)) || (thana && hospitalLower.includes(thana));
      });

      const isUrgent = String(bloodRequest.urgency).toUpperCase().includes('URGENT');
      // If location matches exist (or hospital names a city/district), notify only those local compatible donors
      // If hospital doesn't specify a known district token (e.g. generic facility name) and it's Urgent, target readyForEmergency donors
      const targetedDonors =
        locationMatches.length > 0
          ? locationMatches
          : isUrgent
          ? candidateDonors.filter((d) => d.readyForEmergency)
          : [];

      if (targetedDonors.length === 0) return;

      const title = isUrgent
        ? `Emergency ${recipientGroup} Blood Needed Nearby`
        : `Compatible ${recipientGroup} Donation Opportunity`;
      const message = `${bloodRequest.units} unit(s) of ${recipientGroup} blood needed at ${bloodRequest.hospital}. Your blood group is compatible and your donor profile is currently eligible.`;

      await prisma.notification.createMany({
        data: targetedDonors.map((d) => ({
          userId: d.userId!,
          donorId: d.id,
          bloodRequestId: bloodRequest.id,
          audience: NotificationAudience.MEMBER,
          category: isUrgent
            ? NotificationCategory.EMERGENCY_ALERT
            : NotificationCategory.DONOR_OPPORTUNITY,
          channel: 'IN_APP',
          deliveryStatus: 'DELIVERED_IN_APP',
          title,
          message,
          type: isUrgent ? NotificationType.URGENT_REQUEST : NotificationType.DONATION_REMINDER,
          relatedEntityId: bloodRequest.id,
          relatedEntityType: 'BloodRequest',
          metadata: {
            bloodGroup: recipientGroup,
            hospital: bloodRequest.hospital,
            urgency: isUrgent ? 'Urgent' : 'Pending',
          },
          eventKey: `req-opportunity:${bloodRequest.id}:member:${d.userId}`,
        })),
        skipDuplicates: true,
      });
    } catch (err) {
      console.warn('⚠️ Failed targeted donor notifications:', (err as Error).message);
    }
  }
}

export const notificationsService = new NotificationsService();
