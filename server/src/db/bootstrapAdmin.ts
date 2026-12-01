import { prisma } from './prisma.js';
import { Role, BloodGroup, Gender, DonorStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

/**
 * Optionally provisions an initial Super Admin on first boot when
 * BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are explicitly configured.
 * Never overwrites an existing user's password on restart.
 */
export async function bootstrapSuperAdmin() {
  try {
    const targetEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
    const targetPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;

    if (!targetEmail || !targetPassword) {
      if (env.IS_PRODUCTION) {
        console.log('ℹ️ [BOOTSTRAP] Skipping Super Admin auto-provisioning (BOOTSTRAP_ADMIN_EMAIL/PASSWORD not set).');
      }
      return;
    }

    if (targetPassword.length < 12) {
      console.warn('⚠️ [BOOTSTRAP] BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters. Skipping provisioning.');
      return;
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: targetEmail },
      select: { id: true, email: true, role: true },
    });

    if (existingUser) {
      // Preserve existing credentials; never reset passwords on server startup
      return;
    }

    const targetName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'System Super Admin';
    const targetPhone = process.env.BOOTSTRAP_ADMIN_PHONE?.trim() || null;
    const hashedPassword = await bcrypt.hash(targetPassword, 12);

    const user = await prisma.user.create({
      data: {
        name: targetName,
        email: targetEmail,
        phone: targetPhone,
        password: hashedPassword,
        role: Role.SUPER_ADMIN,
        isActive: true,
      },
    });

    if (targetPhone) {
      const existingDonor = await prisma.donor.findFirst({
        where: { OR: [{ userId: user.id }, { phone: targetPhone }] },
      });

      if (!existingDonor) {
        await prisma.donor.create({
          data: {
            userId: user.id,
            name: targetName,
            phone: targetPhone,
            email: targetEmail,
            bloodGroup: BloodGroup.O_POS,
            gender: Gender.OTHER,
            age: 25,
            district: 'Dhaka',
            thana: 'Central',
            status: DonorStatus.ELIGIBLE,
            totalDonations: 0,
          },
        });
      }
    }

    await prisma.adminUser.upsert({
      where: { email: targetEmail },
      update: {},
      create: {
        name: targetName,
        email: targetEmail,
        password: hashedPassword,
        role: 'SuperAdmin',
      },
    });

    console.log(`👑 [SUPER_ADMIN PROVISIONED]: ${user.name} <${user.email}> - Role: ${user.role}`);
  } catch (error) {
    console.error('⚠️ Failed to bootstrap Super Admin:', error);
  }
}
