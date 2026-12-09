import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import { env } from '../config/env.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../utils/errors.js';
import { locationsService, AddressInput } from './locations.service.js';
import { verificationService } from './verification.service.js';
import { notificationService } from './notification.service.js';
import {
  toPrismaBloodGroup,
  toPrismaGender,
  fromPrismaBloodGroup,
  fromPrismaGender,
  fromPrismaDonorStatus,
} from '../types/shared.js';

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  phone?: string;
  role?: Role;
}

export interface LoginInput {
  email: string;
  password: string;
}

export class AuthService {
  /**
   * Register a new user account
   */
  async register(data: RegisterInput) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable. Registration cannot be processed.');
    }

    const normalizedEmail = data.email.trim().toLowerCase();

    // Check if email is already taken
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictError('An account with this email address already exists.');
    }

    // Hash password securely with bcrypt
    const passwordHash = await bcrypt.hash(data.password, 10);

    const user = await prisma.user.create({
      data: {
        name: data.name.trim(),
        email: normalizedEmail,
        password: passwordHash,
        phone: data.phone?.trim() || null,
        role: Role.DONOR, // Public registrations are strictly assigned Role.DONOR. Admin/staff accounts must be provisioned internally.
        isActive: true,
        emailVerified: false,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        avatarUrl: true,
        emailVerified: true,
        emailVerifiedAt: true,
        isActive: true,
        createdAt: true,
      },
    });

    const token = this.generateToken(user.id, user.email, user.role);
    const verification = await verificationService.issueMemberEmailVerification(
      user.id,
      user.email,
      user.name
    );

    return { user, token, verification };
  }

  /**
   * Authenticate user with email and password
   */
  async login(data: LoginInput) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable. Login cannot be processed.');
    }

    const normalizedEmail = data.email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    if (!user.isActive) {
      throw new UnauthorizedError('This account has been deactivated. Please contact support.');
    }

    let isMatch = false;
    try {
      isMatch = await bcrypt.compare(data.password, user.password);
    } catch {
      isMatch = false;
    }
    if (!isMatch) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    // Update lastLoginAt
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const token = this.generateToken(user.id, user.email, user.role);

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        avatarUrl: user.avatarUrl,
        emailVerified: user.emailVerified,
        emailVerifiedAt: user.emailVerifiedAt,
        isActive: user.isActive,
        createdAt: user.createdAt,
      },
      token,
    };
  }

  /**
   * Get current user profile with linked donor profile and structured Bangladesh addresses
   */
  async getProfile(userId: string) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database unavailable.');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        avatarUrl: true,
        dateOfBirth: true,
        gender: true,
        presentDivisionId: true,
        presentDivisionName: true,
        presentDistrictId: true,
        presentDistrictName: true,
        presentUpazilaId: true,
        presentUpazilaName: true,
        presentUnionId: true,
        presentUnionName: true,
        presentVillageArea: true,
        presentHouseRoad: true,
        presentPostalCode: true,
        presentAddressDetails: true,
        sameAsPresentAddress: true,
        permanentDivisionId: true,
        permanentDivisionName: true,
        permanentDistrictId: true,
        permanentDistrictName: true,
        permanentUpazilaId: true,
        permanentUpazilaName: true,
        permanentUnionId: true,
        permanentUnionName: true,
        permanentVillageArea: true,
        permanentHouseRoad: true,
        permanentPostalCode: true,
        permanentAddressDetails: true,
        isActive: true,
        emailVerified: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        createdAt: true,
        donorProfile: {
          select: {
            id: true,
            bloodGroup: true,
            gender: true,
            age: true,
            district: true,
            thana: true,
            address: true,
            divisionId: true,
            divisionName: true,
            districtId: true,
            upazilaId: true,
            unionId: true,
            unionName: true,
            postalCode: true,
            status: true,
            isAvailable: true,
            readyForEmergency: true,
            totalDonations: true,
            weightKg: true,
            lastDonationDate: true,
            nextEligibleDate: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundError('User profile not found.');
    }

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      dateOfBirth: user.dateOfBirth ? user.dateOfBirth.toISOString().split('T')[0] : null,
      gender: user.gender ? fromPrismaGender(user.gender) : user.donorProfile ? fromPrismaGender(user.donorProfile.gender) : null,
      presentAddress: {
        divisionId: user.presentDivisionId,
        divisionName: user.presentDivisionName,
        districtId: user.presentDistrictId,
        districtName: user.presentDistrictName,
        upazilaId: user.presentUpazilaId,
        upazilaName: user.presentUpazilaName,
        unionId: user.presentUnionId,
        unionName: user.presentUnionName,
        villageArea: user.presentVillageArea,
        houseRoad: user.presentHouseRoad,
        postalCode: user.presentPostalCode,
        details: user.presentAddressDetails,
      },
      sameAsPresentAddress: user.sameAsPresentAddress,
      permanentAddress: {
        divisionId: user.permanentDivisionId,
        divisionName: user.permanentDivisionName,
        districtId: user.permanentDistrictId,
        districtName: user.permanentDistrictName,
        upazilaId: user.permanentUpazilaId,
        upazilaName: user.permanentUpazilaName,
        unionId: user.permanentUnionId,
        unionName: user.permanentUnionName,
        villageArea: user.permanentVillageArea,
        houseRoad: user.permanentHouseRoad,
        postalCode: user.permanentPostalCode,
        details: user.permanentAddressDetails,
      },
      isActive: user.isActive,
      emailVerified: user.emailVerified,
      emailVerifiedAt: user.emailVerifiedAt,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      donorProfile: user.donorProfile
        ? {
            ...user.donorProfile,
            bloodGroup: fromPrismaBloodGroup(user.donorProfile.bloodGroup),
            gender: fromPrismaGender(user.donorProfile.gender),
            status: fromPrismaDonorStatus(user.donorProfile.status),
            address: user.donorProfile.address || null,
            lastDonationDate: user.donorProfile.lastDonationDate
              ? user.donorProfile.lastDonationDate.toISOString()
              : null,
            nextEligibleDate: user.donorProfile.nextEligibleDate
              ? user.donorProfile.nextEligibleDate.toISOString()
              : null,
          }
        : null,
    };
  }

  /**
   * Update profile fields (name, phone, avatarUrl, dateOfBirth, gender, addresses)
   * and optional linked donor profile. Regular members cannot bypass email verification here.
   */
  async updateProfile(
    userId: string,
    data: {
      name?: string;
      email?: string;
      phone?: string | null;
      avatarUrl?: string | null;
      dateOfBirth?: string | null;
      gender?: string | null;
      role?: Role;
      presentAddress?: AddressInput;
      permanentAddress?: AddressInput;
      sameAsPresentAddress?: boolean;
      donor?: {
        bloodGroup?: string;
        gender?: string;
        age?: number;
        district?: string;
        thana?: string;
        address?: string | null;
        divisionId?: number | null;
        divisionName?: string | null;
        districtId?: number | null;
        upazilaId?: number | null;
        unionId?: number | null;
        unionName?: string | null;
        postalCode?: string | null;
        totalDonations?: number;
        readyForEmergency?: boolean;
        isAvailable?: boolean;
        weightKg?: number | null;
      };
    }
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database unavailable.');
    }

    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!currentUser) {
      throw new NotFoundError('User profile not found.');
    }

    const isAdmin = currentUser.role === 'ADMIN' || currentUser.role === 'SUPER_ADMIN';

    let finalEmail = currentUser.email;
    if (data.email) {
      const normalizedEmail = data.email.trim().toLowerCase();
      if (normalizedEmail !== currentUser.email.toLowerCase()) {
        // Regular members must verify new emails via /api/auth/email-change/initiate + /verify
        if (!isAdmin) {
          throw new ForbiddenError(
            'Email address changes require verification. Please use the Change Email verification workflow.'
          );
        }

        const existingEmailUser = await prisma.user.findUnique({
          where: { email: normalizedEmail },
        });
        if (existingEmailUser && existingEmailUser.id !== userId) {
          const isSamePerson =
            existingEmailUser.name.trim().toLowerCase() === currentUser.name.trim().toLowerCase() ||
            (existingEmailUser.phone && currentUser.phone && existingEmailUser.phone.trim() === currentUser.phone.trim());

          if (isAdmin && isSamePerson) {
            const [hasRequests, hasDonations] = await Promise.all([
              prisma.bloodRequest.count({ where: { requesterId: existingEmailUser.id } }),
              prisma.bloodDonation.count({ where: { verifiedById: existingEmailUser.id } }),
            ]);

            if (hasRequests === 0 && hasDonations === 0) {
              const dupDonor = await prisma.donor.findUnique({ where: { userId: existingEmailUser.id } });
              if (dupDonor) {
                const donorDeps = await prisma.bloodDonation.count({ where: { donorId: dupDonor.id } });
                if (donorDeps === 0) {
                  await prisma.donor.delete({ where: { id: dupDonor.id } });
                } else {
                  await prisma.donor.update({ where: { id: dupDonor.id }, data: { userId: null } });
                }
              }
              await prisma.user.delete({ where: { id: existingEmailUser.id } });
            } else {
              throw new ConflictError('An account with this email address already exists.');
            }
          } else {
            throw new ConflictError('An account with this email address already exists.');
          }
        }
        finalEmail = normalizedEmail;
      }
    }

    // Single source of truth for Date of Birth -> Age
    let parsedDob: Date | null | undefined = undefined;
    let derivedAge: number | undefined = undefined;
    if (data.dateOfBirth !== undefined) {
      if (!data.dateOfBirth) {
        parsedDob = null;
      } else {
        const dob = new Date(data.dateOfBirth);
        if (Number.isNaN(dob.getTime())) {
          throw new BadRequestError('Invalid date of birth.');
        }
        const ageYears = this.calculateAge(dob);
        if (ageYears < 13 || ageYears > 100) {
          throw new BadRequestError('Date of birth must represent an age between 13 and 100 years.');
        }
        if (data.donor && (ageYears < 18 || ageYears > 65)) {
          throw new BadRequestError('Registered blood donors must be between 18 and 65 years old.');
        }
        parsedDob = dob;
        derivedAge = ageYears;
      }
    }

    // Validate Present Address & Permanent Address hierarchies
    const resolvedPresent = data.presentAddress
      ? await locationsService.resolveAndValidateAddress(data.presentAddress, 'Present Address')
      : undefined;

    const effectiveSameAsPresent =
      data.sameAsPresentAddress !== undefined
        ? data.sameAsPresentAddress
        : currentUser.sameAsPresentAddress;

    let resolvedPermanent = data.permanentAddress
      ? await locationsService.resolveAndValidateAddress(data.permanentAddress, 'Permanent Address')
      : undefined;

    if (effectiveSameAsPresent) {
      resolvedPermanent = resolvedPresent ?? {
        divisionId: currentUser.presentDivisionId,
        divisionName: currentUser.presentDivisionName,
        districtId: currentUser.presentDistrictId,
        districtName: currentUser.presentDistrictName,
        upazilaId: currentUser.presentUpazilaId,
        upazilaName: currentUser.presentUpazilaName,
        unionId: currentUser.presentUnionId,
        unionName: currentUser.presentUnionName,
        villageArea: currentUser.presentVillageArea,
        houseRoad: currentUser.presentHouseRoad,
        postalCode: currentUser.presentPostalCode,
        details: currentUser.presentAddressDetails,
      };
    }

    const finalPhone = data.phone !== undefined ? (data.phone?.trim() || null) : currentUser.phone;
    const resolvedGender = data.gender
      ? toPrismaGender(data.gender)
      : data.donor?.gender
      ? toPrismaGender(data.donor.gender)
      : undefined;

    // Update User core + personal + address fields
    await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name ? { name: data.name.trim() } : {}),
        ...(data.email ? { email: finalEmail } : {}),
        ...(data.phone !== undefined ? { phone: finalPhone } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
        ...(parsedDob !== undefined ? { dateOfBirth: parsedDob } : {}),
        ...(data.gender === null ? { gender: null } : resolvedGender ? { gender: resolvedGender } : {}),
        ...(data.role && isAdmin ? { role: data.role as Role } : {}),
        ...(data.sameAsPresentAddress !== undefined
          ? { sameAsPresentAddress: data.sameAsPresentAddress }
          : {}),
        ...(resolvedPresent
          ? {
              presentDivisionId: resolvedPresent.divisionId,
              presentDivisionName: resolvedPresent.divisionName,
              presentDistrictId: resolvedPresent.districtId,
              presentDistrictName: resolvedPresent.districtName,
              presentUpazilaId: resolvedPresent.upazilaId,
              presentUpazilaName: resolvedPresent.upazilaName,
              presentUnionId: resolvedPresent.unionId,
              presentUnionName: resolvedPresent.unionName,
              presentVillageArea: resolvedPresent.villageArea,
              presentHouseRoad: resolvedPresent.houseRoad,
              presentPostalCode: resolvedPresent.postalCode,
              presentAddressDetails: resolvedPresent.details,
            }
          : {}),
        ...(resolvedPermanent
          ? {
              permanentDivisionId: resolvedPermanent.divisionId,
              permanentDivisionName: resolvedPermanent.divisionName,
              permanentDistrictId: resolvedPermanent.districtId,
              permanentDistrictName: resolvedPermanent.districtName,
              permanentUpazilaId: resolvedPermanent.upazilaId,
              permanentUpazilaName: resolvedPermanent.upazilaName,
              permanentUnionId: resolvedPermanent.unionId,
              permanentUnionName: resolvedPermanent.unionName,
              permanentVillageArea: resolvedPermanent.villageArea,
              permanentHouseRoad: resolvedPermanent.houseRoad,
              permanentPostalCode: resolvedPermanent.postalCode,
              permanentAddressDetails: resolvedPermanent.details,
            }
          : {}),
      },
    });

    // Keep legacy AdminUser table in sync if this account is present
    try {
      const legacyAdmin = await prisma.adminUser.findUnique({ where: { email: currentUser.email } });
      if (legacyAdmin) {
        if (finalEmail !== currentUser.email) {
          const existingAdminWithFinal = await prisma.adminUser.findUnique({ where: { email: finalEmail } });
          if (existingAdminWithFinal && existingAdminWithFinal.id !== legacyAdmin.id) {
            await prisma.adminUser.delete({ where: { id: existingAdminWithFinal.id } });
          }
        }
        await prisma.adminUser.update({
          where: { id: legacyAdmin.id },
          data: {
            ...(data.name ? { name: data.name.trim() } : {}),
            ...(data.email ? { email: finalEmail } : {}),
            ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
            ...(data.role ? { role: data.role === 'SUPER_ADMIN' ? 'SuperAdmin' : 'Admin' } : {}),
          },
        });
      }
    } catch {}

    // Format summary address string from presentAddress if available
    const formattedPresentAddress = resolvedPresent
      ? [
          resolvedPresent.houseRoad,
          resolvedPresent.villageArea,
          resolvedPresent.unionName,
          resolvedPresent.postalCode ? `Post: ${resolvedPresent.postalCode}` : null,
          resolvedPresent.details,
        ]
          .filter(Boolean)
          .join(', ') || null
      : undefined;

    // If donor details provided, update or create linked donor profile
    if (data.donor) {
      let existingDonor = await prisma.donor.findUnique({
        where: { userId },
      });

      if (!existingDonor && finalPhone) {
        const donorByPhone = await prisma.donor.findUnique({
          where: { phone: finalPhone },
        });
        if (donorByPhone) {
          if (!donorByPhone.userId) {
            existingDonor = await prisma.donor.update({
              where: { id: donorByPhone.id },
              data: { userId },
            });
          } else if (donorByPhone.userId !== userId) {
            throw new ConflictError('This phone number is already registered to another donor profile.');
          }
        }
      }

      const syncedDistrict =
        resolvedPresent?.districtName ||
        data.donor.district?.trim() ||
        currentUser.presentDistrictName ||
        undefined;
      const syncedThana =
        resolvedPresent?.upazilaName ||
        data.donor.thana?.trim() ||
        currentUser.presentUpazilaName ||
        undefined;

      if (existingDonor) {
        const donorUpdate: any = {};
        if (data.name) donorUpdate.name = data.name.trim();
        if (data.email) donorUpdate.email = finalEmail;
        if (finalPhone) donorUpdate.phone = finalPhone;
        if (data.donor.bloodGroup) donorUpdate.bloodGroup = toPrismaBloodGroup(data.donor.bloodGroup);
        if (data.donor.gender) donorUpdate.gender = toPrismaGender(data.donor.gender);
        else if (resolvedGender) donorUpdate.gender = resolvedGender;
        if (derivedAge !== undefined) donorUpdate.age = derivedAge;
        else if (data.donor.age) donorUpdate.age = data.donor.age;
        if (syncedDistrict) donorUpdate.district = syncedDistrict;
        if (syncedThana) donorUpdate.thana = syncedThana;
        if (formattedPresentAddress !== undefined) donorUpdate.address = formattedPresentAddress;
        else if (data.donor.address !== undefined) donorUpdate.address = data.donor.address?.trim() || null;

        if (resolvedPresent) {
          donorUpdate.divisionId = resolvedPresent.divisionId;
          donorUpdate.divisionName = resolvedPresent.divisionName;
          donorUpdate.districtId = resolvedPresent.districtId;
          donorUpdate.upazilaId = resolvedPresent.upazilaId;
          donorUpdate.unionId = resolvedPresent.unionId;
          donorUpdate.unionName = resolvedPresent.unionName;
          donorUpdate.postalCode = resolvedPresent.postalCode;
        } else {
          if (data.donor.divisionId !== undefined) donorUpdate.divisionId = data.donor.divisionId;
          if (data.donor.divisionName !== undefined) donorUpdate.divisionName = data.donor.divisionName;
          if (data.donor.districtId !== undefined) donorUpdate.districtId = data.donor.districtId;
          if (data.donor.upazilaId !== undefined) donorUpdate.upazilaId = data.donor.upazilaId;
          if (data.donor.unionId !== undefined) donorUpdate.unionId = data.donor.unionId;
          if (data.donor.unionName !== undefined) donorUpdate.unionName = data.donor.unionName;
          if (data.donor.postalCode !== undefined) donorUpdate.postalCode = data.donor.postalCode;
        }

        if (data.donor.weightKg !== undefined) donorUpdate.weightKg = data.donor.weightKg;
        if (data.donor.totalDonations !== undefined) {
          donorUpdate.totalDonations = Math.max(0, parseInt(String(data.donor.totalDonations), 10) || 0);
        }
        if (data.donor.readyForEmergency !== undefined) donorUpdate.readyForEmergency = data.donor.readyForEmergency;
        if (data.donor.isAvailable !== undefined) donorUpdate.isAvailable = data.donor.isAvailable;

        try {
          await prisma.donor.update({
            where: { id: existingDonor.id },
            data: donorUpdate,
          });
        } catch (err: any) {
          if (err.code === 'P2002') {
            throw new ConflictError('A donor profile with this phone number already exists.');
          }
          throw err;
        }
      } else {
        if (!finalPhone) {
          throw new BadRequestError('A contact phone number is required to save your donor registration.');
        }

        const donorName = (data.name?.trim() || currentUser.name).trim();
        const bloodGroup = data.donor.bloodGroup ? toPrismaBloodGroup(data.donor.bloodGroup) : toPrismaBloodGroup('O+');
        const gender = data.donor.gender
          ? toPrismaGender(data.donor.gender)
          : resolvedGender || toPrismaGender('Male');
        const age = derivedAge ?? (typeof data.donor.age === 'number' && data.donor.age >= 18 ? data.donor.age : 24);
        const district = syncedDistrict || 'Dhaka';
        const thana = syncedThana || 'Dhanmondi';

        try {
          await prisma.donor.create({
            data: {
              userId,
              name: donorName,
              phone: finalPhone,
              email: finalEmail,
              bloodGroup,
              gender,
              age,
              district,
              thana,
              address: formattedPresentAddress ?? data.donor.address?.trim() ?? null,
              divisionId: resolvedPresent?.divisionId ?? data.donor.divisionId ?? null,
              divisionName: resolvedPresent?.divisionName ?? data.donor.divisionName ?? null,
              districtId: resolvedPresent?.districtId ?? data.donor.districtId ?? null,
              upazilaId: resolvedPresent?.upazilaId ?? data.donor.upazilaId ?? null,
              unionId: resolvedPresent?.unionId ?? data.donor.unionId ?? null,
              unionName: resolvedPresent?.unionName ?? data.donor.unionName ?? null,
              postalCode: resolvedPresent?.postalCode ?? data.donor.postalCode ?? null,
              totalDonations:
                data.donor.totalDonations !== undefined
                  ? Math.max(0, parseInt(String(data.donor.totalDonations), 10) || 0)
                  : 0,
              readyForEmergency: data.donor.readyForEmergency !== undefined ? data.donor.readyForEmergency : true,
              isAvailable: data.donor.isAvailable !== undefined ? data.donor.isAvailable : true,
              weightKg: data.donor.weightKg || null,
            },
          });
        } catch (err: any) {
          if (err.code === 'P2002') {
            throw new ConflictError('A donor profile with this phone number already exists.');
          }
          throw err;
        }
      }
    } else {
      // Sync updated personal/present-address info to existing linked donor profile if present
      const userDonor = await prisma.donor.findUnique({ where: { userId } });
      if (userDonor) {
        const syncUpdate: any = {};
        if (data.name) syncUpdate.name = data.name.trim();
        if (data.email && finalEmail !== currentUser.email) syncUpdate.email = finalEmail;
        if (finalPhone) syncUpdate.phone = finalPhone;
        if (resolvedGender) syncUpdate.gender = resolvedGender;
        if (derivedAge !== undefined && derivedAge >= 18 && derivedAge <= 65) syncUpdate.age = derivedAge;
        if (resolvedPresent) {
          if (resolvedPresent.districtName) syncUpdate.district = resolvedPresent.districtName;
          if (resolvedPresent.upazilaName) syncUpdate.thana = resolvedPresent.upazilaName;
          if (formattedPresentAddress !== undefined) syncUpdate.address = formattedPresentAddress;
          syncUpdate.divisionId = resolvedPresent.divisionId;
          syncUpdate.divisionName = resolvedPresent.divisionName;
          syncUpdate.districtId = resolvedPresent.districtId;
          syncUpdate.upazilaId = resolvedPresent.upazilaId;
          syncUpdate.unionId = resolvedPresent.unionId;
          syncUpdate.unionName = resolvedPresent.unionName;
          syncUpdate.postalCode = resolvedPresent.postalCode;
        }
        if (Object.keys(syncUpdate).length > 0) {
          await prisma.donor.update({ where: { id: userDonor.id }, data: syncUpdate });
        }
      }
    }

    return this.getProfile(userId);
  }

  private calculateAge(dob: Date): number {
    const now = new Date();
    let age = now.getUTCFullYear() - dob.getUTCFullYear();
    const monthDiff = now.getUTCMonth() - dob.getUTCMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
      age--;
    }
    return age;
  }

  /**
   * Change user password securely
   */
  async changePassword(userId: string, currentPass: string, newPass: string) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database unavailable.');
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundError('User not found.');
    }

    const isMatch = await bcrypt.compare(currentPass, user.password);
    if (!isMatch) {
      throw new BadRequestError('Current password does not match our records.');
    }

    const newHash = await bcrypt.hash(newPass, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password: newHash },
    });

    await notificationService.sendSecurityNotification({
      to: user.email,
      recipientName: user.name,
      subject: 'Your RedPulse Password Was Changed',
      heading: 'Password Changed Confirmation',
      summary:
        'Your RedPulse account password was updated from your security settings. If you did not make this change, contact an administrator immediately.',
    });

    return { message: 'Password changed successfully.' };
  }

  private generateToken(userId: string, email: string, role: Role): string {
    return jwt.sign(
      { userId, email, role },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN as any }
    );
  }
}
