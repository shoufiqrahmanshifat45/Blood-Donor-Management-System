import { NotificationCategory, NotificationType, Role } from '@prisma/client';
import { notificationsService } from './notifications.service.js';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import {
  Donor,
  toPrismaBloodGroup,
  fromPrismaBloodGroup,
  toPrismaGender,
  fromPrismaGender,
  toPrismaDonorStatus,
  fromPrismaDonorStatus,
} from '../types/shared.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../utils/errors.js';
import { AuthenticatedUser } from '../types/express.js';

import { maskEmail } from '../utils/privacy.js';

export class DonorsService {
  async searchDonors(
    query: {
      bloodGroup?: string;
      district?: string;
      thana?: string;
      search?: string;
      status?: string;
      isAvailable?: boolean;
      page?: number;
      limit?: number;
    },
    currentUser?: AuthenticatedUser
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const isPrivileged = Boolean(
      currentUser &&
      ([Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR] as Role[]).includes(currentUser.role)
    );

    const where: any = {
      isDeleted: false,
      AND: [
        {
          OR: [
            { userId: null },
            { user: { is: { role: { notIn: [Role.ADMIN, Role.SUPER_ADMIN] } } } },
          ],
        },
      ],
    };
    if (query.bloodGroup && query.bloodGroup !== 'ALL') {
      where.bloodGroup = toPrismaBloodGroup(query.bloodGroup);
    }
    if (query.district && query.district !== 'ALL') {
      where.district = { contains: query.district, mode: 'insensitive' };
    }
    if (query.thana && query.thana !== 'ALL') {
      where.thana = { contains: query.thana, mode: 'insensitive' };
    }
    if (query.status && query.status !== 'ALL') {
      where.status = toPrismaDonorStatus(query.status);
    }
    if (query.isAvailable !== undefined) {
      where.isAvailable = query.isAvailable;
    }
    if (query.search) {
      const searchOr: any[] = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search } },
        { district: { contains: query.search, mode: 'insensitive' } },
        { thana: { contains: query.search, mode: 'insensitive' } },
      ];
      if (isPrivileged) {
        searchOr.push({ email: { contains: query.search, mode: 'insensitive' } });
      }
      where.AND.push({ OR: searchOr });
    }

    const page = query.page || 1;
    const limit = query.limit || 50;
    const skip = (page - 1) * limit;

    const [donors, total] = await Promise.all([
      prisma.donor.findMany({
        where,
        take: limit,
        skip,
        orderBy: [{ isAvailable: 'desc' }, { totalDonations: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          userId: true,
          name: true,
          bloodGroup: true,
          gender: true,
          age: true,
          phone: true,
          email: true,
          district: true,
          thana: true,
          address: true,
          lastDonationDate: true,
          totalDonations: true,
          status: true,
          isAvailable: true,
          readyForEmergency: true,
          weightKg: true,
          nextEligibleDate: true,
          ineligibilityReason: true,
          createdAt: true,
        },
      }),
      prisma.donor.count({ where }),
    ]);

    return {
      donors: donors.map((d) => ({
        id: d.id,
        userId: isPrivileged ? d.userId : null,
        name: d.name,
        bloodGroup: fromPrismaBloodGroup(d.bloodGroup),
        gender: fromPrismaGender(d.gender),
        age: d.age,
        phone: d.phone,
        email: isPrivileged ? d.email : maskEmail(d.email),
        district: d.district,
        thana: d.thana,
        address: isPrivileged ? d.address : null,
        lastDonationDate: d.lastDonationDate ? d.lastDonationDate.toISOString() : null,
        totalDonations: d.totalDonations,
        status: fromPrismaDonorStatus(d.status),
        isAvailable: d.isAvailable,
        readyForEmergency: d.readyForEmergency,
        weightKg: d.weightKg,
        nextEligibleDate: d.nextEligibleDate ? d.nextEligibleDate.toISOString() : null,
        ineligibilityReason: isPrivileged ? d.ineligibilityReason : null,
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

  async getDonorById(id: string, currentUser?: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const d = await prisma.donor.findUnique({
      where: { id },
      include: {
        donations: {
          take: 10,
          orderBy: { donationDate: 'desc' },
          select: {
            id: true,
            units: true,
            donationDate: true,
            location: true,
            bloodGroup: true,
          },
        },
        appointments: {
          take: 5,
          orderBy: { appointmentDate: 'desc' },
          select: {
            id: true,
            appointmentDate: true,
            appointmentTime: true,
            location: true,
            status: true,
          },
        },
      },
    });

    if (!d || d.isDeleted) {
      throw new NotFoundError(`Donor with ID ${id} not found.`);
    }

    const isPrivileged =
      currentUser &&
      ([Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR] as Role[]).includes(currentUser.role);
    const isOwner = Boolean(currentUser && d.userId && d.userId === currentUser.id);
    const isAuthorized = Boolean(isPrivileged || isOwner);

    return {
      id: d.id,
      userId: isAuthorized ? d.userId : null,
      name: d.name,
      bloodGroup: fromPrismaBloodGroup(d.bloodGroup),
      gender: fromPrismaGender(d.gender),
      age: d.age,
      phone: d.phone,
      email: isAuthorized ? d.email : maskEmail(d.email),
      district: d.district,
      thana: d.thana,
      // PRIVACY PROTECTION: Home address only visible to authorized personnel or owner
      address: isAuthorized ? d.address : null,
      lastDonationDate: d.lastDonationDate ? d.lastDonationDate.toISOString() : null,
      totalDonations: d.totalDonations,
      status: fromPrismaDonorStatus(d.status),
      isAvailable: d.isAvailable,
      readyForEmergency: d.readyForEmergency,
      weightKg: d.weightKg,
      nextEligibleDate: d.nextEligibleDate ? d.nextEligibleDate.toISOString() : null,
      // PRIVACY PROTECTION: Private medical ineligibility details redacted for public view
      ineligibilityReason: isAuthorized ? d.ineligibilityReason : null,
      donations: d.donations.map((dn) => ({
        ...dn,
        bloodGroup: fromPrismaBloodGroup(dn.bloodGroup),
        donationDate: dn.donationDate.toISOString(),
      })),
      // PRIVACY PROTECTION: Appointment schedule history only visible to authorized personnel or owner
      appointments: isAuthorized
        ? d.appointments.map((a) => ({
            ...a,
            appointmentDate: a.appointmentDate.toISOString().split('T')[0],
          }))
        : [],
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    };
  }

  async createDonor(data: any, currentUser?: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable. Cannot persist donor.');
    }

    const isAdminOrStaff = Boolean(
      currentUser &&
      ([Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.HOSPITAL_COORDINATOR] as Role[]).includes(currentUser.role)
    );

    // Check unique phone number
    const existingPhone = await prisma.donor.findUnique({
      where: { phone: data.phone.trim() },
    });
    if (existingPhone) {
      if (!isAdminOrStaff && currentUser && existingPhone.userId === currentUser.id) {
        throw new ConflictError('You already have an active donor profile with this phone number. You can update it in your profile settings.');
      }
      // If the donor profile was registered as a guest (userId is null) and a non-admin member claims it
      if (!isAdminOrStaff && currentUser && !existingPhone.userId) {
        const userHasDonor = await prisma.donor.findUnique({ where: { userId: currentUser.id } });
        if (!userHasDonor) {
          const updated = await prisma.donor.update({
            where: { id: existingPhone.id },
            data: {
              userId: currentUser.id,
              name: data.name.trim(),
              bloodGroup: toPrismaBloodGroup(data.bloodGroup),
              gender: toPrismaGender(data.gender),
              age: data.age,
              email: data.email?.trim() || currentUser.email || existingPhone.email,
              district: data.district.trim(),
              thana: data.thana.trim(),
              address: data.address?.trim() || existingPhone.address,
              weightKg: data.weightKg || existingPhone.weightKg,
              lastDonationDate: data.lastDonationDate ? new Date(data.lastDonationDate) : existingPhone.lastDonationDate,
              totalDonations: data.totalDonations !== undefined ? Math.max(0, parseInt(String(data.totalDonations), 10) || 0) : existingPhone.totalDonations,
              isAvailable: data.isAvailable !== undefined ? data.isAvailable : existingPhone.isAvailable,
              readyForEmergency: data.readyForEmergency !== undefined ? data.readyForEmergency : existingPhone.readyForEmergency,
            },
          });
          return {
            id: updated.id,
            name: updated.name,
            bloodGroup: fromPrismaBloodGroup(updated.bloodGroup),
            gender: fromPrismaGender(updated.gender),
            age: updated.age,
            phone: updated.phone,
            email: updated.email,
            district: updated.district,
            thana: updated.thana,
            totalDonations: updated.totalDonations,
            lastDonationDate: updated.lastDonationDate ? updated.lastDonationDate.toISOString() : null,
            status: fromPrismaDonorStatus(updated.status),
            isAvailable: updated.isAvailable,
            readyForEmergency: updated.readyForEmergency,
            createdAt: updated.createdAt.toISOString(),
          };
        }
      }
      throw new ConflictError('A donor profile with this phone number already exists.');
    }

    // Check if non-admin member already has a linked donor profile; admins create independent walk-in donor records
    let userIdToLink: string | null = null;
    if (currentUser && !isAdminOrStaff) {
      const existingProfile = await prisma.donor.findUnique({
        where: { userId: currentUser.id },
      });
      if (existingProfile) {
        throw new ConflictError('You already have an active donor profile linked to your account.');
      }
      userIdToLink = currentUser.id;
    }

    const created = await prisma.donor.create({
      data: {
        userId: userIdToLink,
        name: data.name.trim(),
        bloodGroup: toPrismaBloodGroup(data.bloodGroup),
        gender: toPrismaGender(data.gender),
        age: data.age,
        phone: data.phone.trim(),
        email: data.email?.trim() || null,
        district: data.district.trim(),
        thana: data.thana.trim(),
        address: data.address?.trim() || null,
        weightKg: data.weightKg || null,
        lastDonationDate: data.lastDonationDate ? new Date(data.lastDonationDate) : null,
        totalDonations: data.totalDonations !== undefined ? Math.max(0, parseInt(String(data.totalDonations), 10) || 0) : 0,
        isAvailable: data.isAvailable !== undefined ? data.isAvailable : true,
        readyForEmergency: data.readyForEmergency !== undefined ? data.readyForEmergency : true,
      },
    });

    const formattedGroup = fromPrismaBloodGroup(created.bloodGroup);
    // Notify Admins operationally about new donor registration
    await notificationsService.notifyAdminsOperational({
      title: `New Donor Registered (${formattedGroup})`,
      message: `${created.name} (${formattedGroup}) registered from ${created.district}, ${created.thana}.`,
      category: NotificationCategory.DONOR_REGISTRATION,
      type: NotificationType.INFO,
      donorId: created.id,
      relatedEntityType: 'Donor',
      relatedEntityId: created.id,
      eventKey: `donor-registered:${created.id}`,
    });

    // Welcome notification in Member Portal if linked to a user account
    if (created.userId) {
      await notificationsService.notifyMemberUser({
        userId: created.userId,
        title: `Welcome as a Verified ${formattedGroup} Donor`,
        message: `Your donor profile in ${created.district}, ${created.thana} is now active. You will receive targeted alerts when nearby patients need compatible blood.`,
        category: NotificationCategory.SYSTEM_ANNOUNCEMENT,
        type: NotificationType.INFO,
        donorId: created.id,
        relatedEntityType: 'Donor',
        relatedEntityId: created.id,
        eventKey: `donor-welcome:${created.id}`,
      });
    }

    return {
      id: created.id,
      name: created.name,
      bloodGroup: fromPrismaBloodGroup(created.bloodGroup),
      gender: fromPrismaGender(created.gender),
      age: created.age,
      phone: created.phone,
      email: created.email,
      district: created.district,
      thana: created.thana,
      totalDonations: created.totalDonations,
      lastDonationDate: created.lastDonationDate ? created.lastDonationDate.toISOString() : null,
      status: fromPrismaDonorStatus(created.status),
      isAvailable: created.isAvailable,
      readyForEmergency: created.readyForEmergency,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updateDonor(id: string, data: any, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database unavailable.');
    }

    const existing = await prisma.donor.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Donor with ID ${id} not found.`);
    }

    // Ownership check: regular user can only modify their own profile
    const isStaffOrAdmin = currentUser.role === Role.ADMIN || currentUser.role === Role.SUPER_ADMIN || currentUser.role === Role.STAFF;
    const isOwner = existing.userId === currentUser.id;

    if (!isStaffOrAdmin && !isOwner) {
      throw new ForbiddenError("You do not have permission to modify another user's donor profile.");
    }

    // Only staff/admin can change clinical status or clinical deferral reasons
    const updatePayload: any = {};
    if (data.name) updatePayload.name = data.name.trim();
    if (data.bloodGroup) updatePayload.bloodGroup = toPrismaBloodGroup(data.bloodGroup);
    if (data.gender) updatePayload.gender = toPrismaGender(data.gender);
    if (data.age) updatePayload.age = data.age;
    if (data.phone) updatePayload.phone = data.phone.trim();
    if (data.email !== undefined) updatePayload.email = data.email?.trim() || null;
    if (data.district) updatePayload.district = data.district.trim();
    if (data.thana) updatePayload.thana = data.thana.trim();
    if (data.address !== undefined) updatePayload.address = data.address?.trim() || null;
    if (data.weightKg !== undefined) updatePayload.weightKg = data.weightKg;
    if (data.totalDonations !== undefined) {
      updatePayload.totalDonations = Math.max(0, parseInt(String(data.totalDonations), 10) || 0);
    }
    if (data.lastDonationDate !== undefined) {
      updatePayload.lastDonationDate = data.lastDonationDate ? new Date(data.lastDonationDate) : null;
    }
    if (data.isAvailable !== undefined) updatePayload.isAvailable = data.isAvailable;
    if (data.readyForEmergency !== undefined) updatePayload.readyForEmergency = data.readyForEmergency;

    if (isStaffOrAdmin) {
      if (data.status) updatePayload.status = toPrismaDonorStatus(data.status);
      if (data.ineligibilityReason !== undefined) updatePayload.ineligibilityReason = data.ineligibilityReason;
      if (data.nextEligibleDate !== undefined) {
        updatePayload.nextEligibleDate = data.nextEligibleDate ? new Date(data.nextEligibleDate) : null;
      }
    }

    const updated = await prisma.donor.update({
      where: { id },
      data: updatePayload,
    });

    if (
      (data.isAvailable !== undefined && data.isAvailable !== existing.isAvailable) ||
      (data.status !== undefined && updated.status !== existing.status)
    ) {
      await notificationsService.notifyAdminsOperational({
        title: `Donor Availability / Status Changed`,
        message: `${updated.name} (${fromPrismaBloodGroup(updated.bloodGroup)}) is now ${updated.isAvailable ? 'Available' : 'Unavailable'} · Status: ${fromPrismaDonorStatus(updated.status)}.`,
        category: NotificationCategory.DONOR_AVAILABILITY,
        type: NotificationType.INFO,
        donorId: updated.id,
        relatedEntityType: 'Donor',
        relatedEntityId: updated.id,
        eventKey: `donor-status:${updated.id}:${updated.updatedAt.toISOString()}`,
      });
    }

    return {
      id: updated.id,
      name: updated.name,
      bloodGroup: fromPrismaBloodGroup(updated.bloodGroup),
      gender: fromPrismaGender(updated.gender),
      age: updated.age,
      phone: updated.phone,
      email: updated.email,
      district: updated.district,
      thana: updated.thana,
      totalDonations: updated.totalDonations,
      lastDonationDate: updated.lastDonationDate ? updated.lastDonationDate.toISOString() : null,
      status: fromPrismaDonorStatus(updated.status),
      isAvailable: updated.isAvailable,
      readyForEmergency: updated.readyForEmergency,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async updateAvailability(id: string, data: { isAvailable?: boolean; readyForEmergency?: boolean }, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database unavailable.');
    }

    const existing = await prisma.donor.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Donor with ID ${id} not found.`);
    }

    const isStaffOrAdmin = currentUser.role === Role.ADMIN || currentUser.role === Role.SUPER_ADMIN || currentUser.role === Role.STAFF;
    const isOwner = existing.userId === currentUser.id;

    if (!isStaffOrAdmin && !isOwner) {
      throw new ForbiddenError('You can only update your own donor availability.');
    }

    const updated = await prisma.donor.update({
      where: { id },
      data: {
        ...(data.isAvailable !== undefined ? { isAvailable: data.isAvailable } : {}),
        ...(data.readyForEmergency !== undefined ? { readyForEmergency: data.readyForEmergency } : {}),
      },
    });

    if (data.isAvailable !== undefined && data.isAvailable !== existing.isAvailable) {
      await notificationsService.notifyAdminsOperational({
        title: `Donor Availability Updated`,
        message: `${updated.name} (${fromPrismaBloodGroup(updated.bloodGroup)}) marked ${updated.isAvailable ? 'Available for donation' : 'Temporarily Unavailable'}.`,
        category: NotificationCategory.DONOR_AVAILABILITY,
        type: NotificationType.INFO,
        donorId: updated.id,
        relatedEntityType: 'Donor',
        relatedEntityId: updated.id,
        eventKey: `donor-avail:${updated.id}:${updated.updatedAt.toISOString()}`,
      });
    }

    return {
      id: updated.id,
      isAvailable: updated.isAvailable,
      readyForEmergency: updated.readyForEmergency,
    };
  }

  async deleteDonor(id: string, currentUser: AuthenticatedUser) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database unavailable.');
    }

    const existing = await prisma.donor.findUnique({
      where: { id },
      include: {
        user: { select: { role: true } },
        _count: {
          select: {
            donations: true,
            appointments: true,
            assignedRequests: true,
          },
        },
      },
    });
    if (!existing || existing.isDeleted) {
      throw new NotFoundError(`Donor with ID ${id} not found.`);
    }

    // Protect Admin/Super Admin linked profiles from accidental deletion
    if (existing.user && (existing.user.role === Role.ADMIN || existing.user.role === Role.SUPER_ADMIN)) {
      throw new ForbiddenError('Donor records linked to Admin or Super Admin accounts cannot be deleted.');
    }

    const hasHistory =
      existing._count.donations > 0 ||
      existing._count.appointments > 0 ||
      existing._count.assignedRequests > 0;

    if (hasHistory) {
      await prisma.donor.update({
        where: { id },
        data: {
          isDeleted: true,
          deletedAt: new Date(),
          deletedById: currentUser.id,
          isAvailable: false,
          readyForEmergency: false,
        },
      });
      return {
        softDeleted: true,
        message: 'Donor profile archived safely (soft-deleted) while preserving historical donation and appointment records.',
      };
    }

    await prisma.donor.delete({ where: { id } });
    return {
      softDeleted: false,
      message: 'Donor profile deleted successfully.',
    };
  }
}
