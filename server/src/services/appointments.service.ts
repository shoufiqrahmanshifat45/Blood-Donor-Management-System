import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import {
  CreateAppointmentDto,
  toPrismaBloodGroup,
  fromPrismaBloodGroup,
  toPrismaAppointmentStatus,
  fromPrismaAppointmentStatus,
} from '../types/shared.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../utils/errors.js';

import { AppointmentStatus, DonorStatus, NotificationCategory, NotificationType, Role } from '@prisma/client';
import { AuthenticatedUser } from '../types/express.js';
import { notificationsService } from './notifications.service.js';

const ADMIN_STAFF_ROLES: Role[] = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.STAFF,
  Role.HOSPITAL_COORDINATOR,
];

export class AppointmentsService {
  async getAppointments(
    query: {
      status?: string;
      date?: string;
      donorId?: string;
      bloodRequestId?: string;
      search?: string;
      page?: number;
      limit?: number;
    },
    currentUser: AuthenticatedUser
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const where: any = {};
    if (query.status) {
      where.status = toPrismaAppointmentStatus(query.status);
    }
    if (query.date) {
      const start = new Date(`${query.date}T00:00:00.000Z`);
      const end = new Date(`${query.date}T23:59:59.999Z`);
      where.appointmentDate = { gte: start, lte: end };
    }
    if (query.donorId) {
      where.donorId = query.donorId;
    }
    if (query.bloodRequestId) {
      where.bloodRequestId = query.bloodRequestId;
    }
    if (query.search) {
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { donorName: { contains: query.search, mode: 'insensitive' } },
            { donorPhone: { contains: query.search } },
            { location: { contains: query.search, mode: 'insensitive' } },
          ],
        },
      ];
    }

    // Role-based privacy scoping: general members see only their own appointments
    const isStaffOrAdmin = ADMIN_STAFF_ROLES.includes(currentUser.role);
    if (!isStaffOrAdmin) {
      const linkedDonor = await prisma.donor.findUnique({
        where: { userId: currentUser.id },
      });

      const userRecord = await prisma.user.findUnique({
        where: { id: currentUser.id },
        select: { phone: true },
      });

      const conditions: any[] = [];
      if (linkedDonor) {
        conditions.push({ donorId: linkedDonor.id });
        if (linkedDonor.phone) conditions.push({ donorPhone: linkedDonor.phone });
      }
      if (userRecord?.phone) {
        conditions.push({ donorPhone: userRecord.phone });
      }

      if (conditions.length > 0) {
        where.OR = conditions;
      } else {
        return {
          appointments: [],
          pagination: { total: 0, page: 1, limit: query.limit || 30, totalPages: 0 },
        };
      }
    }

    const page = query.page || 1;
    const limit = query.limit || 30;
    const skip = (page - 1) * limit;

    const [records, total] = await Promise.all([
      prisma.appointment.findMany({
        where,
        take: limit,
        skip,
        orderBy: [{ appointmentDate: 'asc' }, { createdAt: 'desc' }],
        include: {
          donor: {
            select: { id: true, name: true, phone: true, email: true, isAvailable: true, status: true },
          },
          bloodRequest: {
            select: { id: true, patientName: true, hospital: true, bloodGroup: true, urgency: true },
          },
        },
      }),
      prisma.appointment.count({ where }),
    ]);

    return {
      appointments: records.map((r) => ({
        id: r.id,
        donorId: r.donorId,
        bloodRequestId: r.bloodRequestId,
        donorName: r.donorName,
        donorPhone: r.donorPhone,
        bloodGroup: fromPrismaBloodGroup(r.bloodGroup),
        appointmentDate: r.appointmentDate.toISOString().split('T')[0],
        appointmentTime: r.appointmentTime,
        location: r.location,
        status: fromPrismaAppointmentStatus(r.status),
        notes: r.notes,
        donor: r.donor,
        bloodRequest: r.bloodRequest
          ? {
              ...r.bloodRequest,
              bloodGroup: fromPrismaBloodGroup(r.bloodRequest.bloodGroup),
            }
          : null,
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

  async getAppointmentById(id: string, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const record = await prisma.appointment.findUnique({
      where: { id },
      include: {
        donor: {
          select: { id: true, userId: true, name: true, phone: true, bloodGroup: true, district: true },
        },
        bloodRequest: {
          select: { id: true, patientName: true, hospital: true, urgency: true },
        },
      },
    });

    if (!record) {
      throw new NotFoundError(`Appointment with ID ${id} not found.`);
    }

    const isStaffOrAdmin = ADMIN_STAFF_ROLES.includes(currentUser.role);
    if (!isStaffOrAdmin) {
      const userRecord = await prisma.user.findUnique({
        where: { id: currentUser.id },
        select: { phone: true },
      });
      const ownsByDonor = Boolean(record.donor?.userId && record.donor.userId === currentUser.id);
      const ownsByPhone = Boolean(userRecord?.phone && userRecord.phone === record.donorPhone);
      if (!ownsByDonor && !ownsByPhone) {
        throw new ForbiddenError('You can only inspect your own appointments.');
      }
    }

    return {
      id: record.id,
      donorId: record.donorId,
      bloodRequestId: record.bloodRequestId,
      donorName: record.donorName,
      donorPhone: record.donorPhone,
      bloodGroup: fromPrismaBloodGroup(record.bloodGroup),
      appointmentDate: record.appointmentDate.toISOString().split('T')[0],
      appointmentTime: record.appointmentTime,
      location: record.location,
      status: fromPrismaAppointmentStatus(record.status),
      notes: record.notes,
      donor: record.donor,
      bloodRequest: record.bloodRequest,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private async ensureNoConflict(params: {
    appointmentDate: Date;
    appointmentTime: string;
    donorId?: string | null;
    donorPhone: string;
    excludeId?: string;
  }) {
    const dayStart = new Date(params.appointmentDate);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(params.appointmentDate);
    dayEnd.setUTCHours(23, 59, 59, 999);

    const identityOr: any[] = [{ donorPhone: params.donorPhone.trim() }];
    if (params.donorId) {
      identityOr.push({ donorId: params.donorId });
    }

    const conflict = await prisma.appointment.findFirst({
      where: {
        ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
        status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
        appointmentDate: { gte: dayStart, lte: dayEnd },
        appointmentTime: { equals: params.appointmentTime.trim(), mode: 'insensitive' },
        OR: identityOr,
      },
    });

    if (conflict) {
      throw new ConflictError(
        'This donor already has an active appointment scheduled at that date and time.'
      );
    }
  }

  async createAppointment(dto: CreateAppointmentDto & { donorId?: string | null; bloodRequestId?: string | null; status?: string; notes?: string | null }) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Cannot schedule appointment: Database service is offline.');
    }

    const parsedDate = new Date(dto.appointmentDate);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new BadRequestError('Invalid appointment date.');
    }

    let matchingDonor: any = null;
    if (dto.donorId) {
      matchingDonor = await prisma.donor.findUnique({
        where: { id: dto.donorId },
      });
      if (!matchingDonor || matchingDonor.isDeleted) {
        throw new NotFoundError(`Donor with ID ${dto.donorId} not found.`);
      }
    } else {
      matchingDonor = await prisma.donor.findFirst({
        where: { phone: dto.donorPhone.trim(), isDeleted: false },
      });
    }

    if (matchingDonor) {
      if (!matchingDonor.isAvailable || matchingDonor.status === DonorStatus.INELIGIBLE) {
        throw new BadRequestError(
          `Donor ${matchingDonor.name} is currently unavailable or medically ineligible for scheduling.`
        );
      }
      if (matchingDonor.nextEligibleDate && parsedDate < matchingDonor.nextEligibleDate) {
        throw new BadRequestError(
          `Selected appointment date is before donor's next eligible date (${matchingDonor.nextEligibleDate.toISOString().split('T')[0]}).`
        );
      }
    }

    if (dto.bloodRequestId) {
      const reqRecord = await prisma.bloodRequest.findUnique({ where: { id: dto.bloodRequestId } });
      if (!reqRecord) {
        throw new NotFoundError(`Blood request with ID ${dto.bloodRequestId} not found.`);
      }
    }

    const resolvedPhone = matchingDonor ? matchingDonor.phone : dto.donorPhone.trim();
    const resolvedName = matchingDonor ? matchingDonor.name : dto.donorName.trim();
    const resolvedGroup = matchingDonor ? matchingDonor.bloodGroup : toPrismaBloodGroup(dto.bloodGroup);

    await this.ensureNoConflict({
      appointmentDate: parsedDate,
      appointmentTime: dto.appointmentTime,
      donorId: matchingDonor?.id || null,
      donorPhone: resolvedPhone,
    });

    const record = await prisma.appointment.create({
      data: {
        donorId: matchingDonor ? matchingDonor.id : null,
        bloodRequestId: dto.bloodRequestId || null,
        donorName: resolvedName,
        donorPhone: resolvedPhone,
        bloodGroup: resolvedGroup,
        appointmentDate: parsedDate,
        appointmentTime: dto.appointmentTime.trim(),
        location: dto.location.trim(),
        status: toPrismaAppointmentStatus(dto.status || 'Scheduled'),
        notes: dto.notes?.trim() || null,
      },
    });

    const dateLabel = record.appointmentDate.toISOString().split('T')[0];
    // Operational Admin alert for new appointment booking
    await notificationsService.notifyAdminsOperational({
      title: `New Donation Appointment Scheduled`,
      message: `${record.donorName} (${fromPrismaBloodGroup(record.bloodGroup)}) booked for ${dateLabel} at ${record.appointmentTime} (${record.location}).`,
      category: NotificationCategory.APPOINTMENT_UPDATE,
      type: NotificationType.APPOINTMENT,
      donorId: record.donorId,
      bloodRequestId: record.bloodRequestId,
      appointmentId: record.id,
      relatedEntityType: 'Appointment',
      relatedEntityId: record.id,
      eventKey: `appt-created:${record.id}`,
    });

    // Member appointment notification if linked donor has a user account
    if (matchingDonor?.userId) {
      await notificationsService.notifyMemberUser({
        userId: matchingDonor.userId,
        title: `Donation Appointment Scheduled`,
        message: `Your blood donation appointment at ${record.location} is scheduled for ${dateLabel} (${record.appointmentTime}).`,
        category: NotificationCategory.APPOINTMENT_UPDATE,
        type: NotificationType.APPOINTMENT,
        donorId: matchingDonor.id,
        bloodRequestId: record.bloodRequestId,
        appointmentId: record.id,
        relatedEntityType: 'Appointment',
        relatedEntityId: record.id,
        eventKey: `appt-member-created:${record.id}`,
      });
    }

    return {
      id: record.id,
      donorId: record.donorId,
      bloodRequestId: record.bloodRequestId,
      donorName: record.donorName,
      donorPhone: record.donorPhone,
      bloodGroup: fromPrismaBloodGroup(record.bloodGroup),
      appointmentDate: record.appointmentDate.toISOString().split('T')[0],
      appointmentTime: record.appointmentTime,
      location: record.location,
      status: fromPrismaAppointmentStatus(record.status),
      notes: record.notes,
      createdAt: record.createdAt.toISOString(),
    };
  }

  async updateAppointment(
    id: string,
    dto: {
      appointmentDate?: string;
      appointmentTime?: string;
      location?: string;
      status?: string;
      bloodRequestId?: string | null;
      notes?: string | null;
    }
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database is offline. Unable to update appointment.');
    }

    const existing = await prisma.appointment.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Appointment with ID ${id} not found.`);
    }

    const nextDate = dto.appointmentDate ? new Date(dto.appointmentDate) : existing.appointmentDate;
    if (Number.isNaN(nextDate.getTime())) {
      throw new BadRequestError('Invalid appointment date.');
    }
    const nextTime = dto.appointmentTime ? dto.appointmentTime.trim() : existing.appointmentTime;
    const nextStatus = dto.status ? toPrismaAppointmentStatus(dto.status) : existing.status;

    if (
      (dto.appointmentDate || dto.appointmentTime) &&
      (nextStatus === AppointmentStatus.SCHEDULED || nextStatus === AppointmentStatus.CONFIRMED)
    ) {
      await this.ensureNoConflict({
        appointmentDate: nextDate,
        appointmentTime: nextTime,
        donorId: existing.donorId,
        donorPhone: existing.donorPhone,
        excludeId: id,
      });
    }

    if (dto.bloodRequestId) {
      const reqRecord = await prisma.bloodRequest.findUnique({ where: { id: dto.bloodRequestId } });
      if (!reqRecord) {
        throw new NotFoundError(`Blood request with ID ${dto.bloodRequestId} not found.`);
      }
    }

    const updated = await prisma.appointment.update({
      where: { id },
      data: {
        appointmentDate: nextDate,
        appointmentTime: nextTime,
        ...(dto.location ? { location: dto.location.trim() } : {}),
        ...(dto.status ? { status: nextStatus } : {}),
        ...(dto.bloodRequestId !== undefined ? { bloodRequestId: dto.bloodRequestId || null } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
      },
      include: { donor: { select: { userId: true } } },
    });

    const newStatusLabel = fromPrismaAppointmentStatus(updated.status);
    const dateLabel = updated.appointmentDate.toISOString().split('T')[0];

    if (updated.donor?.userId) {
      await notificationsService.notifyMemberUser({
        userId: updated.donor.userId,
        title: `Appointment Updated (${newStatusLabel})`,
        message: `Your donation appointment at ${updated.location} is now ${newStatusLabel} for ${dateLabel} (${updated.appointmentTime}).`,
        category: NotificationCategory.APPOINTMENT_UPDATE,
        type: NotificationType.APPOINTMENT,
        donorId: updated.donorId,
        bloodRequestId: updated.bloodRequestId,
        appointmentId: updated.id,
        relatedEntityType: 'Appointment',
        relatedEntityId: updated.id,
        eventKey: `appt-updated:${updated.id}:${updated.updatedAt.toISOString()}`,
      });
    }

    if (newStatusLabel === 'Cancelled' || newStatusLabel === 'NoShow') {
      await notificationsService.notifyAdminsOperational({
        title: `Appointment ${newStatusLabel}`,
        message: `${updated.donorName} appointment on ${dateLabel} (${updated.appointmentTime}) marked ${newStatusLabel}.`,
        category: NotificationCategory.APPOINTMENT_UPDATE,
        type: NotificationType.APPOINTMENT,
        donorId: updated.donorId,
        bloodRequestId: updated.bloodRequestId,
        appointmentId: updated.id,
        relatedEntityType: 'Appointment',
        relatedEntityId: updated.id,
        eventKey: `appt-admin-status:${updated.id}:${newStatusLabel}`,
      });
    }

    return {
      id: updated.id,
      donorId: updated.donorId,
      bloodRequestId: updated.bloodRequestId,
      donorName: updated.donorName,
      donorPhone: updated.donorPhone,
      bloodGroup: fromPrismaBloodGroup(updated.bloodGroup),
      appointmentDate: updated.appointmentDate.toISOString().split('T')[0],
      appointmentTime: updated.appointmentTime,
      location: updated.location,
      status: fromPrismaAppointmentStatus(updated.status),
      notes: updated.notes,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async updateAppointmentStatus(id: string, status: string, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database is offline. Unable to update appointment status.');
    }

    const existing = await prisma.appointment.findUnique({
      where: { id },
      include: { donor: { select: { userId: true } } },
    });
    if (!existing) {
      throw new NotFoundError(`Appointment with ID ${id} not found.`);
    }

    const isStaffOrAdmin = ADMIN_STAFF_ROLES.includes(currentUser.role);
    if (!isStaffOrAdmin) {
      const userRecord = await prisma.user.findUnique({
        where: { id: currentUser.id },
        select: { phone: true },
      });
      const ownsByDonor = Boolean(existing.donor?.userId && existing.donor.userId === currentUser.id);
      const ownsByPhone = Boolean(userRecord?.phone && userRecord.phone === existing.donorPhone);
      if (!ownsByDonor && !ownsByPhone) {
        throw new ForbiddenError('You do not have permission to update this appointment.');
      }
      if (status !== 'Cancelled') {
        throw new ForbiddenError('Members can only cancel their own appointments.');
      }
    }

    const updated = await prisma.appointment.update({
      where: { id },
      data: {
        status: toPrismaAppointmentStatus(status),
      },
    });

    const newStatusLabel = fromPrismaAppointmentStatus(updated.status);
    const dateLabel = updated.appointmentDate.toISOString().split('T')[0];

    if (existing.donor?.userId && updated.status !== existing.status) {
      await notificationsService.notifyMemberUser({
        userId: existing.donor.userId,
        title: `Appointment ${newStatusLabel}`,
        message: `Your donation appointment at ${updated.location} on ${dateLabel} (${updated.appointmentTime}) is now ${newStatusLabel}.`,
        category: NotificationCategory.APPOINTMENT_UPDATE,
        type: NotificationType.APPOINTMENT,
        donorId: updated.donorId,
        bloodRequestId: updated.bloodRequestId,
        appointmentId: updated.id,
        relatedEntityType: 'Appointment',
        relatedEntityId: updated.id,
        eventKey: `appt-status-member:${updated.id}:${newStatusLabel}`,
      });
    }

    if (
      updated.status !== existing.status &&
      (newStatusLabel === 'Cancelled' || newStatusLabel === 'NoShow' || newStatusLabel === 'Confirmed')
    ) {
      await notificationsService.notifyAdminsOperational({
        title: `Appointment ${newStatusLabel}`,
        message: `${updated.donorName} appointment at ${updated.location} on ${dateLabel} marked ${newStatusLabel}.`,
        category: NotificationCategory.APPOINTMENT_UPDATE,
        type: NotificationType.APPOINTMENT,
        donorId: updated.donorId,
        bloodRequestId: updated.bloodRequestId,
        appointmentId: updated.id,
        relatedEntityType: 'Appointment',
        relatedEntityId: updated.id,
        eventKey: `appt-status-admin:${updated.id}:${newStatusLabel}`,
      });
    }

    return {
      id: updated.id,
      donorId: updated.donorId,
      bloodRequestId: updated.bloodRequestId,
      donorName: updated.donorName,
      donorPhone: updated.donorPhone,
      bloodGroup: fromPrismaBloodGroup(updated.bloodGroup),
      appointmentDate: updated.appointmentDate.toISOString().split('T')[0],
      appointmentTime: updated.appointmentTime,
      location: updated.location,
      status: fromPrismaAppointmentStatus(updated.status),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteAppointment(id: string) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const existing = await prisma.appointment.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Appointment with ID ${id} not found.`);
    }

    await prisma.appointment.delete({ where: { id } });
    return { message: 'Appointment deleted successfully.' };
  }
}
