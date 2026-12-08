import { z } from 'zod';

const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
const appointmentStatuses = ['Scheduled', 'Confirmed', 'Completed', 'Cancelled', 'NoShow'] as const;

export const createAppointmentSchema = z.object({
  donorId: z.string().trim().min(1).optional().nullable(),
  bloodRequestId: z.string().trim().min(1).optional().nullable(),
  donorName: z.string().trim().min(2, 'Donor name is required').max(100),
  donorPhone: z.string().trim().regex(/^\+?[0-9\s-]{7,20}$/, 'Valid contact phone number is required'),
  bloodGroup: z.enum(bloodGroups, { message: 'Invalid blood group' }),
  appointmentDate: z.string().min(1, 'Appointment date is required'),
  appointmentTime: z.string().min(1, 'Appointment time is required'),
  location: z.string().trim().min(2, 'Location is required').max(150),
  status: z.enum(['Scheduled', 'Confirmed']).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const updateAppointmentSchema = z.object({
  appointmentDate: z.string().min(1).optional(),
  appointmentTime: z.string().min(1).optional(),
  location: z.string().trim().min(2).max(150).optional(),
  status: z.enum(appointmentStatuses).optional(),
  bloodRequestId: z.string().trim().min(1).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const updateAppointmentStatusSchema = z.object({
  status: z.enum(appointmentStatuses, {
    message: 'Status must be Scheduled, Confirmed, Completed, Cancelled, or NoShow',
  }),
});

export const appointmentQuerySchema = z.object({
  status: z.enum(appointmentStatuses).optional(),
  date: z.string().optional(),
  donorId: z.string().optional(),
  bloodRequestId: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
