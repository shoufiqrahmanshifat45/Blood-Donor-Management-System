import { NotificationCategory, NotificationType, Role } from '@prisma/client';
import { notificationsService } from './notifications.service.js';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import {
  CreateBloodRequestDto,
  BloodRequestItem,
  toPrismaBloodGroup,
  fromPrismaBloodGroup,
  toPrismaUrgency,
  fromPrismaUrgency,
} from '../types/shared.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../utils/errors.js';
import { AuthenticatedUser } from '../types/express.js';

export class BloodRequestsService {
  async getRequests(query: {
    urgency?: string;
    bloodGroup?: string;
    hospital?: string;
    requesterId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const where: any = {};
    if (query.urgency) {
      where.urgency = toPrismaUrgency(query.urgency);
    }
    if (query.bloodGroup) {
      where.bloodGroup = toPrismaBloodGroup(query.bloodGroup);
    }
    if (query.hospital) {
      where.hospital = { contains: query.hospital, mode: 'insensitive' };
    }
    if (query.requesterId) {
      where.requesterId = query.requesterId;
    }
    if (query.search) {
      where.OR = [
        { patientName: { contains: query.search, mode: 'insensitive' } },
        { hospital: { contains: query.search, mode: 'insensitive' } },
        { contactPhone: { contains: query.search } },
      ];
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const [records, total] = await Promise.all([
      prisma.bloodRequest.findMany({
        where,
        take: limit,
        skip,
        orderBy: [{ urgency: 'asc' }, { createdAt: 'desc' }],
        include: {
          requester: {
            select: { id: true, name: true, role: true },
          },
          assignedDonor: {
            select: { id: true, name: true, bloodGroup: true, phone: true },
          },
        },
      }),
      prisma.bloodRequest.count({ where }),
    ]);

    return {
      requests: records.map((r) => ({
        id: r.id,
        patientName: r.patientName,
        hospital: r.hospital,
        bloodGroup: fromPrismaBloodGroup(r.bloodGroup),
        units: r.units,
        urgency: fromPrismaUrgency(r.urgency),
        timeAgo: this.formatTimeAgo(r.createdAt),
        contactPhone: r.contactPhone,
        contactName: r.contactName,
        requiredDate: r.requiredDate ? r.requiredDate.toISOString() : null,
        fulfilledUnits: r.fulfilledUnits,
        assignedDonorId: r.assignedDonorId,
        assignedDonor: r.assignedDonor
          ? {
              ...r.assignedDonor,
              bloodGroup: fromPrismaBloodGroup(r.assignedDonor.bloodGroup),
            }
          : null,
        requester: r.requester,
        notes: r.notes,
        createdAt: r.createdAt.toISOString(),
      })),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getRequestById(id: string) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const record = await prisma.bloodRequest.findUnique({
      where: { id },
      include: {
        requester: {
          select: { id: true, name: true, email: true, phone: true, role: true },
        },
        donations: {
          include: {
            donor: {
              select: { id: true, name: true, bloodGroup: true, phone: true },
            },
          },
        },
      },
    });

    if (!record) {
      throw new NotFoundError(`Blood request with ID ${id} not found.`);
    }

    return {
      id: record.id,
      patientName: record.patientName,
      hospital: record.hospital,
      bloodGroup: fromPrismaBloodGroup(record.bloodGroup),
      units: record.units,
      urgency: fromPrismaUrgency(record.urgency),
      timeAgo: this.formatTimeAgo(record.createdAt),
      contactPhone: record.contactPhone,
      contactName: record.contactName,
      requiredDate: record.requiredDate ? record.requiredDate.toISOString() : null,
      fulfilledUnits: record.fulfilledUnits,
      requester: record.requester,
      notes: record.notes,
      donations: record.donations.map((d) => ({
        id: d.id,
        units: d.units,
        donationDate: d.donationDate.toISOString(),
        location: d.location,
        donor: {
          ...d.donor,
          bloodGroup: fromPrismaBloodGroup(d.donor.bloodGroup),
        },
      })),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  async createRequest(dto: CreateBloodRequestDto, currentUser?: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Cannot persist blood request: Database is unavailable.');
    }

    const record = await prisma.bloodRequest.create({
      data: {
        patientName: dto.patientName.trim(),
        hospital: dto.hospital.trim(),
        bloodGroup: toPrismaBloodGroup(dto.bloodGroup),
        units: dto.units || 1,
        urgency: toPrismaUrgency(dto.urgency || 'Urgent'),
        contactPhone: dto.contactPhone.trim(),
        contactName: (dto as any).contactName?.trim() || null,
        requiredDate: (dto as any).requiredDate ? new Date((dto as any).requiredDate) : null,
        notes: dto.notes?.trim() || null,
        requesterId: currentUser?.id || null,
      },
    });

    const formattedGroup = fromPrismaBloodGroup(record.bloodGroup);
    const formattedUrgency = fromPrismaUrgency(record.urgency);
    const isUrgent = formattedUrgency === 'Urgent';

    // 1. Operational Admin Alert
    await notificationsService.notifyAdminsOperational({
      title: isUrgent
        ? `Emergency ${formattedGroup} Blood Request`
        : `New ${formattedGroup} Blood Request`,
      message: `${record.units} unit(s) of ${formattedGroup} needed for ${record.patientName} at ${record.hospital} (${formattedUrgency}).`,
      category: isUrgent ? NotificationCategory.EMERGENCY_ALERT : NotificationCategory.BLOOD_REQUEST,
      type: isUrgent ? NotificationType.URGENT_REQUEST : NotificationType.INFO,
      bloodRequestId: record.id,
      relatedEntityType: 'BloodRequest',
      relatedEntityId: record.id,
      eventKey: `blood-req-created:${record.id}`,
    });

    // 2. Requester Confirmation in Member Portal
    if (record.requesterId) {
      await notificationsService.notifyMemberUser({
        userId: record.requesterId,
        title: `Blood Request Submitted (${formattedGroup})`,
        message: `Your request for ${record.units} unit(s) of ${formattedGroup} blood at ${record.hospital} has been logged as ${formattedUrgency}.`,
        category: NotificationCategory.REQUEST_UPDATE,
        type: NotificationType.INFO,
        bloodRequestId: record.id,
        relatedEntityType: 'BloodRequest',
        relatedEntityId: record.id,
        eventKey: `req-submitted:${record.id}`,
      });
    }

    // 3. Targeted Eligible Compatible Donor Alerts
    await notificationsService.notifyMatchingDonorsForRequest(record);

    return {
      id: record.id,
      patientName: record.patientName,
      hospital: record.hospital,
      bloodGroup: fromPrismaBloodGroup(record.bloodGroup),
      units: record.units,
      urgency: fromPrismaUrgency(record.urgency),
      timeAgo: 'Just now',
      contactPhone: record.contactPhone,
      contactName: record.contactName,
      notes: record.notes,
      createdAt: record.createdAt.toISOString(),
    };
  }

  async updateRequest(id: string, dto: any, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const existing = await prisma.bloodRequest.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Blood request with ID ${id} not found.`);
    }

    const isStaffOrAdmin =
      currentUser.role === Role.ADMIN ||
      currentUser.role === Role.SUPER_ADMIN ||
      currentUser.role === Role.STAFF ||
      currentUser.role === Role.HOSPITAL_COORDINATOR;
    const isOwner = existing.requesterId === currentUser.id;

    if (!isStaffOrAdmin && !isOwner) {
      throw new ForbiddenError('You do not have permission to modify this blood request.');
    }

    if (dto.assignedDonorId) {
      const donor = await prisma.donor.findUnique({ where: { id: dto.assignedDonorId } });
      if (!donor || donor.isDeleted) {
        throw new NotFoundError(`Donor with ID ${dto.assignedDonorId} not found.`);
      }
      if (!donor.isAvailable || donor.status === 'INELIGIBLE') {
        throw new BadRequestError(`Donor ${donor.name} is currently unavailable or medically ineligible.`);
      }
    }

    const updated = await prisma.bloodRequest.update({
      where: { id },
      data: {
        ...(dto.patientName ? { patientName: dto.patientName.trim() } : {}),
        ...(dto.hospital ? { hospital: dto.hospital.trim() } : {}),
        ...(dto.bloodGroup ? { bloodGroup: toPrismaBloodGroup(dto.bloodGroup) } : {}),
        ...(dto.units !== undefined ? { units: dto.units } : {}),
        ...(dto.contactPhone ? { contactPhone: dto.contactPhone.trim() } : {}),
        ...(dto.contactName !== undefined ? { contactName: dto.contactName?.trim() || null } : {}),
        ...(dto.requiredDate !== undefined ? { requiredDate: dto.requiredDate ? new Date(dto.requiredDate) : null } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        ...(dto.fulfilledUnits !== undefined ? { fulfilledUnits: dto.fulfilledUnits } : {}),
        ...(dto.urgency ? { urgency: toPrismaUrgency(dto.urgency) } : {}),
        ...(dto.assignedDonorId !== undefined ? { assignedDonorId: dto.assignedDonorId || null } : {}),
      },
      include: {
        assignedDonor: {
          select: { id: true, name: true, userId: true, bloodGroup: true, phone: true },
        },
      },
    });

    // Notify Assigned Donor & Requester when a donor assignment changes
    if (
      dto.assignedDonorId &&
      dto.assignedDonorId !== existing.assignedDonorId &&
      updated.assignedDonor
    ) {
      const grp = fromPrismaBloodGroup(updated.bloodGroup);
      if (updated.assignedDonor.userId) {
        await notificationsService.notifyMemberUser({
          userId: updated.assignedDonor.userId,
          title: `You Have Been Assigned to a ${grp} Blood Request`,
          message: `Coordinators matched your ${grp} profile with ${updated.patientName} at ${updated.hospital}. Check My Blood Requests for details.`,
          category: NotificationCategory.DONOR_OPPORTUNITY,
          type: NotificationType.URGENT_REQUEST,
          donorId: updated.assignedDonor.id,
          bloodRequestId: updated.id,
          relatedEntityType: 'BloodRequest',
          relatedEntityId: updated.id,
          eventKey: `req-assigned-donor:${updated.id}:${updated.assignedDonor.id}`,
        });
      }
      if (updated.requesterId) {
        await notificationsService.notifyMemberUser({
          userId: updated.requesterId,
          title: `Donor Assigned to Your ${grp} Request`,
          message: `A compatible volunteer donor (${updated.assignedDonor.name}) has been assigned for your request at ${updated.hospital}.`,
          category: NotificationCategory.REQUEST_UPDATE,
          type: NotificationType.INFO,
          bloodRequestId: updated.id,
          relatedEntityType: 'BloodRequest',
          relatedEntityId: updated.id,
          eventKey: `req-assigned-req:${updated.id}:${updated.assignedDonor.id}`,
        });
      }
    }

    // Notify requester & Admins if status changed meaningfully
    if (dto.urgency && updated.urgency !== existing.urgency) {
      const newStatusLabel = fromPrismaUrgency(updated.urgency);
      const grp = fromPrismaBloodGroup(updated.bloodGroup);
      if (updated.requesterId) {
        await notificationsService.notifyMemberUser({
          userId: updated.requesterId,
          title: `Blood Request Status: ${newStatusLabel}`,
          message: `Your ${grp} blood request for ${updated.patientName} at ${updated.hospital} is now ${newStatusLabel}.`,
          category: NotificationCategory.REQUEST_UPDATE,
          type: NotificationType.INFO,
          bloodRequestId: updated.id,
          relatedEntityType: 'BloodRequest',
          relatedEntityId: updated.id,
          eventKey: `req-status:${updated.id}:${newStatusLabel}`,
        });
      }
      if (newStatusLabel === 'Cancelled' || newStatusLabel === 'Fulfilled') {
        await notificationsService.notifyAdminsOperational({
          title: `Blood Request ${newStatusLabel} (${grp})`,
          message: `Blood request for ${updated.patientName} at ${updated.hospital} was marked ${newStatusLabel}.`,
          category: NotificationCategory.REQUEST_UPDATE,
          type: NotificationType.INFO,
          bloodRequestId: updated.id,
          relatedEntityType: 'BloodRequest',
          relatedEntityId: updated.id,
          eventKey: `req-admin-status:${updated.id}:${newStatusLabel}`,
        });
      }
    }

    return {
      id: updated.id,
      patientName: updated.patientName,
      hospital: updated.hospital,
      bloodGroup: fromPrismaBloodGroup(updated.bloodGroup),
      units: updated.units,
      urgency: fromPrismaUrgency(updated.urgency),
      contactPhone: updated.contactPhone,
      contactName: updated.contactName,
      fulfilledUnits: updated.fulfilledUnits,
      assignedDonorId: updated.assignedDonorId,
      assignedDonor: updated.assignedDonor
        ? {
            ...updated.assignedDonor,
            bloodGroup: fromPrismaBloodGroup(updated.assignedDonor.bloodGroup),
          }
        : null,
      notes: updated.notes,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async updateRequestStatus(id: string, status: string, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database is offline. Unable to update blood request status.');
    }

    const existing = await prisma.bloodRequest.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Blood request with ID ${id} not found.`);
    }

    const isStaffOrAdmin =
      currentUser.role === Role.ADMIN ||
      currentUser.role === Role.SUPER_ADMIN ||
      currentUser.role === Role.STAFF ||
      currentUser.role === Role.HOSPITAL_COORDINATOR;
    const isOwner = existing.requesterId === currentUser.id;

    if (!isStaffOrAdmin && !isOwner) {
      throw new ForbiddenError('You do not have permission to change the status of this blood request.');
    }

    const updated = await prisma.bloodRequest.update({
      where: { id },
      data: {
        urgency: toPrismaUrgency(status),
      },
    });

    const newStatusLabel = fromPrismaUrgency(updated.urgency);
    const grp = fromPrismaBloodGroup(updated.bloodGroup);

    if (updated.requesterId && updated.urgency !== existing.urgency) {
      await notificationsService.notifyMemberUser({
        userId: updated.requesterId,
        title: `Blood Request ${newStatusLabel} (${grp})`,
        message: `Your ${grp} blood request at ${updated.hospital} has been updated to ${newStatusLabel}.`,
        category: NotificationCategory.REQUEST_UPDATE,
        type: NotificationType.INFO,
        bloodRequestId: updated.id,
        relatedEntityType: 'BloodRequest',
        relatedEntityId: updated.id,
        eventKey: `req-status:${updated.id}:${newStatusLabel}`,
      });
    }

    if (
      updated.urgency !== existing.urgency &&
      (newStatusLabel === 'Cancelled' || newStatusLabel === 'Fulfilled' || newStatusLabel === 'Urgent')
    ) {
      await notificationsService.notifyAdminsOperational({
        title: `Blood Request ${newStatusLabel} (${grp})`,
        message: `Request for ${updated.patientName} (${grp}) at ${updated.hospital} transitioned to ${newStatusLabel}.`,
        category:
          newStatusLabel === 'Urgent'
            ? NotificationCategory.EMERGENCY_ALERT
            : NotificationCategory.REQUEST_UPDATE,
        type: newStatusLabel === 'Urgent' ? NotificationType.URGENT_REQUEST : NotificationType.INFO,
        bloodRequestId: updated.id,
        relatedEntityType: 'BloodRequest',
        relatedEntityId: updated.id,
        eventKey: `req-admin-status:${updated.id}:${newStatusLabel}`,
      });
    }

    return {
      id: updated.id,
      patientName: updated.patientName,
      hospital: updated.hospital,
      bloodGroup: fromPrismaBloodGroup(updated.bloodGroup),
      units: updated.units,
      urgency: fromPrismaUrgency(updated.urgency),
      timeAgo: this.formatTimeAgo(updated.createdAt),
      contactPhone: updated.contactPhone,
      notes: updated.notes,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteRequest(id: string, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const existing = await prisma.bloodRequest.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Blood request with ID ${id} not found.`);
    }

    const isStaffOrAdmin =
      currentUser.role === Role.ADMIN ||
      currentUser.role === Role.SUPER_ADMIN ||
      currentUser.role === Role.STAFF;
    const isOwner = existing.requesterId === currentUser.id;

    if (!isStaffOrAdmin && !isOwner) {
      throw new ForbiddenError('You do not have permission to delete this blood request.');
    }

    await prisma.bloodRequest.delete({ where: { id } });
    return { message: 'Blood request deleted successfully.' };
  }

  private formatTimeAgo(date: Date): string {
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (seconds < 60) return 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  }
}
