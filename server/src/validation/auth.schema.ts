import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100, 'Name cannot exceed 100 characters'),
  email: z.string().trim().email('Invalid email address format').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(100, 'Password is too long'),
  phone: z.string().trim().regex(/^\+?[0-9\s-]{7,20}$/, 'Invalid phone number format').optional(),
  // Public registration role is strictly enforced on the backend as DONOR
});

export const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address format').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export const organizationInitiateSchema = z.object({
  email: z.string().trim().email('Invalid organizational email format').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export const organizationVerifySchema = z.object({
  challengeId: z.string().uuid('Invalid verification challenge identifier'),
  code: z.string().trim().min(6, 'Verification code must be 6 digits').max(8),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Invalid email address format').toLowerCase(),
});

export const resetPasswordSchema = z
  .object({
    challengeId: z.string().uuid('Invalid reset challenge identifier').optional(),
    email: z.string().trim().email('Valid email address is required').optional(),
    code: z.string().trim().min(6, 'Reset code must be 6 digits').max(8),
    newPassword: z.string().min(6, 'New password must be at least 6 characters').max(100),
  })
  .refine((data) => Boolean(data.challengeId || data.email), {
    message: 'Either challengeId or email is required',
  });

export const verifyEmailSchema = z.object({
  challengeId: z.string().uuid('Invalid verification challenge identifier').optional(),
  code: z.string().trim().min(6, 'Verification code must be 6 digits').max(8),
});

export const resendCodeSchema = z.object({
  purpose: z.enum(['ADMIN_LOGIN', 'EMAIL_VERIFICATION', 'PASSWORD_RESET', 'EMAIL_CHANGE']),
  challengeId: z.string().uuid('Invalid verification challenge identifier').optional(),
  email: z.string().trim().email('Valid email address is required').optional(),
});

export const initiateEmailChangeSchema = z.object({
  newEmail: z.string().trim().email('Please enter a valid new email address').toLowerCase(),
});

export const verifyEmailChangeSchema = z.object({
  challengeId: z.string().uuid('Invalid verification challenge identifier'),
  code: z.string().trim().min(6, 'Verification code must be 6 digits').max(8),
});

export const addressInputSchema = z.object({
  divisionId: z.coerce.number().int().positive().optional().nullable(),
  divisionName: z.string().trim().max(120).optional().nullable(),
  districtId: z.coerce.number().int().positive().optional().nullable(),
  districtName: z.string().trim().max(120).optional().nullable(),
  upazilaId: z.coerce.number().int().positive().optional().nullable(),
  upazilaName: z.string().trim().max(120).optional().nullable(),
  unionId: z.coerce.number().int().positive().optional().nullable(),
  unionName: z.string().trim().max(120).optional().nullable(),
  villageArea: z.string().trim().max(200).optional().nullable(),
  houseRoad: z.string().trim().max(200).optional().nullable(),
  postalCode: z
    .string()
    .trim()
    .regex(/^[0-9]{4}$/, 'Bangladesh postal code must be 4 digits')
    .optional()
    .nullable()
    .or(z.literal('')),
  details: z.string().trim().max(400).optional().nullable(),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100).optional(),
  email: z.string().trim().email('Invalid email address format').toLowerCase().optional(),
  phone: z.string().trim().regex(/^\+?[0-9\s-]{7,20}$/, 'Invalid phone number format').optional().nullable().or(z.literal('')),
  avatarUrl: z.string().optional().nullable(),
  dateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Date of birth must be in YYYY-MM-DD format')
    .optional()
    .nullable()
    .or(z.literal('')),
  gender: z.enum(['Male', 'Female', 'Other']).optional().nullable(),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'STAFF', 'VOLUNTEER', 'DONOR', 'HOSPITAL_COORDINATOR']).optional(),
  presentAddress: addressInputSchema.optional(),
  permanentAddress: addressInputSchema.optional(),
  sameAsPresentAddress: z.boolean().optional(),
  donor: z
    .object({
      bloodGroup: z.string().optional(),
      age: z.coerce.number().int().min(18, 'Donor must be at least 18 years old').max(65, 'Donor must be 65 or younger').optional(),
      gender: z.enum(['Male', 'Female', 'Other']).optional(),
      district: z.string().optional(),
      thana: z.string().optional(),
      address: z.string().optional().nullable(),
      divisionId: z.coerce.number().int().positive().optional().nullable(),
      divisionName: z.string().trim().max(120).optional().nullable(),
      districtId: z.coerce.number().int().positive().optional().nullable(),
      upazilaId: z.coerce.number().int().positive().optional().nullable(),
      unionId: z.coerce.number().int().positive().optional().nullable(),
      unionName: z.string().trim().max(120).optional().nullable(),
      postalCode: z.string().trim().max(10).optional().nullable(),
      totalDonations: z.coerce.number().int().min(0).max(500).optional(),
      readyForEmergency: z.boolean().optional(),
      isAvailable: z.boolean().optional(),
      weightKg: z.coerce.number().min(40).max(200).optional().nullable(),
    })
    .optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters').max(100),
});
