import {
  AppointmentStatus,
  DonationStatus,
  NotificationAudience,
  NotificationCategory,
  NotificationType,
  RequestUrgency,
  Role,
  StockStatus,
} from '@prisma/client';
import { notificationsService } from './notifications.service.js';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import {
  toPrismaBloodGroup,
  fromPrismaBloodGroup,
  toPrismaDonationStatus,
  fromPrismaDonationStatus,
} from '../types/shared.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../utils/errors.js';
import { AuthenticatedUser } from '../types/express.js';

function computeStockStatus(units: number): StockStatus {
  if (units < 5) return StockStatus.CRITICAL;
  if (units < 20) return StockStatus.LOW;
  return StockStatus.GOOD;
}

export class DonationsService {
  async getDonations(
    query: {
      donorId?: string;
      bloodRequestId?: string;
      bloodGroup?: string;
      status?: string;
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
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    // Strict privacy scoping: General members (DONOR, VOLUNTEER) can ONLY see their own verified donations
    const allowedAdminRoles: Role[] = [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR];
    const isStaffOrAdmin = allowedAdminRoles.includes(currentUser.role);

    if (!isStaffOrAdmin) {
      const linkedDonor = await prisma.donor.findUnique({
        where: { userId: currentUser.id },
      });

      if (!linkedDonor) {
        return {
          donations: [],
          pagination: { total: 0, page, limit, totalPages: 0 },
        };
      }

      where.donorId = linkedDonor.id;
    } else {
      if (query.donorId) where.donorId = query.donorId;
    }

    if (query.bloodRequestId) where.bloodRequestId = query.bloodRequestId;
    if (query.bloodGroup) where.bloodGroup = toPrismaBloodGroup(query.bloodGroup);
    if (query.status) where.status = toPrismaDonationStatus(query.status);
    if (query.search) {
      where.OR = [
        { location: { contains: query.search, mode: 'insensitive' } },
        { donor: { name: { contains: query.search, mode: 'insensitive' } } },
        { donor: { phone: { contains: query.search } } },
      ];
    }

    const [donations, total] = await Promise.all([
      prisma.bloodDonation.findMany({
        where,
        take: limit,
        skip,
        orderBy: { donationDate: 'desc' },
        include: {
          donor: {
            select: { id: true, name: true, phone: true, bloodGroup: true, district: true },
          },
          bloodRequest: {
            select: { id: true, patientName: true, hospital: true, urgency: true },
          },
          verifiedBy: {
            select: { id: true, name: true, role: true },
          },
        },
      }),
      prisma.bloodDonation.count({ where }),
    ]);

    return {
      donations: donations.map((d) => ({
        id: d.id,
        donorId: d.donorId,
        donorName: d.donor.name,
        bloodRequestId: d.bloodRequestId,
        appointmentId: d.appointmentId,
        units: d.units,
        status: fromPrismaDonationStatus(d.status),
        donationDate: d.donationDate.toISOString(),
        location: d.location,
        bloodGroup: fromPrismaBloodGroup(d.bloodGroup),
        notes: d.notes,
        donor: {
          ...d.donor,
          bloodGroup: fromPrismaBloodGroup(d.donor.bloodGroup),
        },
        bloodRequest: d.bloodRequest,
        verifiedById: d.verifiedById,
        verifiedBy: d.verifiedBy,
        createdAt: d.createdAt.toISOString(),
      })),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getDonationById(id: string, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const donation = await prisma.bloodDonation.findUnique({
      where: { id },
      include: {
        donor: {
          select: { id: true, userId: true, name: true, phone: true, email: true, bloodGroup: true, district: true, thana: true },
        },
        bloodRequest: true,
        verifiedBy: {
          select: { id: true, name: true, role: true, email: true },
        },
      },
    });

    if (!donation) {
      throw new NotFoundError(`Donation record with ID ${id} not found.`);
    }

    const allowedAdminRoles: Role[] = [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR];
    const isStaffOrAdmin = allowedAdminRoles.includes(currentUser.role);

    if (!isStaffOrAdmin && donation.donor.userId !== currentUser.id) {
      const { ForbiddenError } = await import('../utils/errors.js');
      throw new ForbiddenError('Access denied: You can only view your own verified donation records.');
    }

    return {
      ...donation,
      bloodGroup: fromPrismaBloodGroup(donation.bloodGroup),
      donationDate: donation.donationDate.toISOString(),
      createdAt: donation.createdAt.toISOString(),
      donor: {
        ...donation.donor,
        bloodGroup: fromPrismaBloodGroup(donation.donor.bloodGroup),
      },
    };
  }

  async createDonation(data: any, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    // Verify donor exists and is not soft-deleted
    const donor = await prisma.donor.findUnique({
      where: { id: data.donorId },
    });
    if (!donor || donor.isDeleted) {
      throw new NotFoundError(`Donor with ID ${data.donorId} does not exist.`);
    }

    const bloodGroupEnum = toPrismaBloodGroup(data.bloodGroup || donor.bloodGroup);
    const units = data.units || 1;
    const donationDate = data.donationDate ? new Date(data.donationDate) : new Date();
    const statusEnum = toPrismaDonationStatus(data.status || 'Completed');

    // Verify blood request if provided
    let bloodRequest: any = null;
    if (data.bloodRequestId) {
      bloodRequest = await prisma.bloodRequest.findUnique({
        where: { id: data.bloodRequestId },
      });
      if (!bloodRequest) {
        throw new NotFoundError(`Blood request with ID ${data.bloodRequestId} does not exist.`);
      }
    }

    // Verify appointment & prevent duplicate donation for same appointment
    let appointment: any = null;
    if (data.appointmentId) {
      appointment = await prisma.appointment.findUnique({
        where: { id: data.appointmentId },
      });
      if (!appointment) {
        throw new NotFoundError(`Appointment with ID ${data.appointmentId} does not exist.`);
      }
      const existingAppointmentDonation = await prisma.bloodDonation.findUnique({
        where: { appointmentId: data.appointmentId },
      });
      if (existingAppointmentDonation) {
        throw new ConflictError('A blood donation has already been recorded for this appointment.');
      }
    }

    // Prevent accidental rapid double submission of identical donation
    const recentWindowStart = new Date(Date.now() - 10 * 1000);
    const recentDuplicate = await prisma.bloodDonation.findFirst({
      where: {
        donorId: donor.id,
        units,
        location: data.location.trim(),
        bloodGroup: bloodGroupEnum,
        createdAt: { gte: recentWindowStart },
      },
    });
    if (recentDuplicate) {
      throw new ConflictError('Duplicate donation submission detected. Please wait before submitting an identical record.');
    }

    // Execute database operations atomically
    const created = await prisma.$transaction(async (tx) => {
      // 1. Create BloodDonation
      const record = await tx.bloodDonation.create({
        data: {
          donorId: donor.id,
          bloodRequestId: bloodRequest ? bloodRequest.id : null,
          appointmentId: appointment ? appointment.id : null,
          bloodGroup: bloodGroupEnum,
          units,
          status: statusEnum,
          donationDate,
          location: data.location.trim(),
          notes: data.notes?.trim() || null,
          verifiedById: currentUser.id,
        },
      });

      // Only apply donor stats, blood stock, and request fulfillment for COMPLETED donations
      if (statusEnum === DonationStatus.COMPLETED) {
        // 2. Update donor total donations & calculate 90-day cooldown
        const nextEligible = new Date(donationDate);
        nextEligible.setDate(nextEligible.getDate() + 90);

        await tx.donor.update({
          where: { id: donor.id },
          data: {
            totalDonations: { increment: units },
            lastDonationDate: donationDate,
            nextEligibleDate: nextEligible,
          },
        });

        // 3. Update BloodStock inventory (increment units & recompute status)
        const existingStock = await tx.bloodStock.findUnique({ where: { bloodGroup: bloodGroupEnum } });
        const nextAvailable = (existingStock?.availableUnits ?? 0) + units;
        await tx.bloodStock.upsert({
          where: { bloodGroup: bloodGroupEnum },
          create: {
            bloodGroup: bloodGroupEnum,
            availableUnits: units,
            status: computeStockStatus(units),
          },
          update: {
            availableUnits: nextAvailable,
            status: computeStockStatus(nextAvailable),
          },
        });

        // 4. If fulfilling blood request, increment fulfilledUnits
        if (bloodRequest) {
          const newFulfilled = bloodRequest.fulfilledUnits + units;
          const newUrgency = newFulfilled >= bloodRequest.units ? RequestUrgency.FULFILLED : bloodRequest.urgency;
          await tx.bloodRequest.update({
            where: { id: bloodRequest.id },
            data: {
              fulfilledUnits: newFulfilled,
              urgency: newUrgency,
            },
          });
        }

        // 5. Mark linked appointment completed if linked
        if (appointment && appointment.status !== AppointmentStatus.COMPLETED) {
          await tx.appointment.update({
            where: { id: appointment.id },
            data: { status: AppointmentStatus.COMPLETED },
          });
        }

        // 6. Notify donor if registered user account exists (Member Portal feed only)
        if (donor.userId) {
          await tx.notification.create({
            data: {
              userId: donor.userId,
              donorId: donor.id,
              senderId: currentUser.id,
              audience: NotificationAudience.MEMBER,
              category: NotificationCategory.DONATION_UPDATE,
              recipientLabel: donor.name,
              title: 'Thank You for Your Blood Donation!',
              message: `Your donation of ${units} unit(s) of ${fromPrismaBloodGroup(bloodGroupEnum)} blood at ${data.location} was verified. You saved lives today!`,
              type: NotificationType.INFO,
              relatedEntityId: record.id,
              relatedEntityType: 'BloodDonation',
              eventKey: `donation-verified:${record.id}`,
            },
          });
        }
      }

      return record;
    }, {
      maxWait: 15000,
      timeout: 30000,
    });

    if (created.status === DonationStatus.PENDING) {
      await notificationsService.notifyAdminsOperational({
        title: `Pending Donation Requires Verification`,
        message: `Donation entry for ${donor.name} (${fromPrismaBloodGroup(bloodGroupEnum)}, ${units} unit(s)) at ${data.location} is pending verification.`,
        category: NotificationCategory.DONATION_UPDATE,
        type: NotificationType.INFO,
        donorId: donor.id,
        relatedEntityType: 'BloodDonation',
        relatedEntityId: created.id,
        eventKey: `donation-pending:${created.id}`,
      });
    }

    return {
      id: created.id,
      donorId: created.donorId,
      bloodRequestId: created.bloodRequestId,
      appointmentId: created.appointmentId,
      bloodGroup: fromPrismaBloodGroup(created.bloodGroup),
      units: created.units,
      status: fromPrismaDonationStatus(created.status),
      donationDate: created.donationDate.toISOString(),
      location: created.location,
      notes: created.notes,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updateDonation(
    id: string,
    data: { status?: string; location?: string; donationDate?: string | null; notes?: string | null },
    currentUser: AuthenticatedUser
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const allowedRoles: Role[] = [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR];
    if (!allowedRoles.includes(currentUser.role)) {
      throw new ForbiddenError('Insufficient permissions to update donation records.');
    }

    const existing = await prisma.bloodDonation.findUnique({
      where: { id },
      include: { donor: true, bloodRequest: true },
    });
    if (!existing) {
      throw new NotFoundError(`Donation record with ID ${id} not found.`);
    }

    const nextStatus = data.status ? toPrismaDonationStatus(data.status) : existing.status;
    const nextDate = data.donationDate ? new Date(data.donationDate) : existing.donationDate;

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.bloodDonation.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(data.location ? { location: data.location.trim() } : {}),
          ...(data.donationDate ? { donationDate: nextDate } : {}),
          ...(data.notes !== undefined ? { notes: data.notes?.trim() || null } : {}),
        },
      });

      // Handle status transition stock/stats deltas cleanly
      if (existing.status !== DonationStatus.COMPLETED && nextStatus === DonationStatus.COMPLETED) {
        const nextEligible = new Date(nextDate);
        nextEligible.setDate(nextEligible.getDate() + 90);
        await tx.donor.update({
          where: { id: existing.donorId },
          data: {
            totalDonations: { increment: existing.units },
            lastDonationDate: nextDate,
            nextEligibleDate: nextEligible,
          },
        });
        const stock = await tx.bloodStock.findUnique({ where: { bloodGroup: existing.bloodGroup } });
        const nextAvailable = (stock?.availableUnits ?? 0) + existing.units;
        await tx.bloodStock.upsert({
          where: { bloodGroup: existing.bloodGroup },
          create: {
            bloodGroup: existing.bloodGroup,
            availableUnits: existing.units,
            status: computeStockStatus(existing.units),
          },
          update: {
            availableUnits: nextAvailable,
            status: computeStockStatus(nextAvailable),
          },
        });
        if (existing.bloodRequestId && existing.bloodRequest) {
          const nextFulfilled = existing.bloodRequest.fulfilledUnits + existing.units;
          await tx.bloodRequest.update({
            where: { id: existing.bloodRequestId },
            data: {
              fulfilledUnits: nextFulfilled,
              urgency: nextFulfilled >= existing.bloodRequest.units ? RequestUrgency.FULFILLED : existing.bloodRequest.urgency,
            },
          });
        }
      } else if (existing.status === DonationStatus.COMPLETED && nextStatus !== DonationStatus.COMPLETED) {
        const nextDonorTotal = Math.max(0, existing.donor.totalDonations - existing.units);
        await tx.donor.update({
          where: { id: existing.donorId },
          data: { totalDonations: nextDonorTotal },
        });
        const stock = await tx.bloodStock.findUnique({ where: { bloodGroup: existing.bloodGroup } });
        if (stock) {
          const nextAvailable = Math.max(0, stock.availableUnits - existing.units);
          await tx.bloodStock.update({
            where: { bloodGroup: existing.bloodGroup },
            data: {
              availableUnits: nextAvailable,
              status: computeStockStatus(nextAvailable),
            },
          });
        }
        if (existing.bloodRequestId && existing.bloodRequest) {
          const nextFulfilled = Math.max(0, existing.bloodRequest.fulfilledUnits - existing.units);
          await tx.bloodRequest.update({
            where: { id: existing.bloodRequestId },
            data: { fulfilledUnits: nextFulfilled },
          });
        }
      }

      return record;
    }, {
      maxWait: 15000,
      timeout: 30000,
    });

    return {
      id: updated.id,
      donorId: updated.donorId,
      bloodRequestId: updated.bloodRequestId,
      appointmentId: updated.appointmentId,
      bloodGroup: fromPrismaBloodGroup(updated.bloodGroup),
      units: updated.units,
      status: fromPrismaDonationStatus(updated.status),
      donationDate: updated.donationDate.toISOString(),
      location: updated.location,
      notes: updated.notes,
      createdAt: updated.createdAt.toISOString(),
    };
  }
}
