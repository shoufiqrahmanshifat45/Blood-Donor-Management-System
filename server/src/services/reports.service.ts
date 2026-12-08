import { DonationStatus, RequestUrgency, AppointmentStatus, Role } from '@prisma/client';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import {
  BloodGroup,
  ReportExportData,
  ReportExportQuery,
  fromPrismaAppointmentStatus,
  fromPrismaBloodGroup,
  fromPrismaDonationStatus,
  fromPrismaDonorStatus,
  fromPrismaGender,
  fromPrismaStockStatus,
  fromPrismaUrgency,
  toPrismaAppointmentStatus,
  toPrismaBloodGroup,
  toPrismaDonationStatus,
  toPrismaDonorStatus,
  toPrismaUrgency,
} from '../types/shared.js';
import { ServiceUnavailableError } from '../utils/errors.js';
import { AuthenticatedUser } from '../types/express.js';

export class ReportsService {
  async getReportExportData(
    query: ReportExportQuery,
    currentUser: AuthenticatedUser
  ): Promise<ReportExportData> {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable. Cannot compile reports.');
    }

    const activeDonorWhere: any = {
      isDeleted: false,
      OR: [
        { userId: null },
        { user: { is: { role: { notIn: [Role.ADMIN, Role.SUPER_ADMIN] } } } },
      ],
    };

    const start = query.startDate ? new Date(`${query.startDate}T00:00:00.000Z`) : null;
    const end = query.endDate ? new Date(`${query.endDate}T23:59:59.999Z`) : null;
    const hasDateFilter = Boolean((start && !Number.isNaN(start.getTime())) || (end && !Number.isNaN(end.getTime())));

    const dateRange: any = {};
    if (start && !Number.isNaN(start.getTime())) dateRange.gte = start;
    if (end && !Number.isNaN(end.getTime())) dateRange.lte = end;

    const bloodGroupPrisma =
      query.bloodGroup && query.bloodGroup !== 'ALL' ? toPrismaBloodGroup(query.bloodGroup) : undefined;

    // 1. Summary totals (always reflecting overall active real database metrics)
    const [
      totalDonors,
      eligibleDonors,
      availableDonors,
      totalDonations,
      completedUnitsAgg,
      totalRequests,
      urgentRequests,
      pendingRequests,
      fulfilledRequests,
      stocks,
      scheduledAppointments,
      confirmedAppointments,
      completedAppointments,
      bloodGroupCounts,
    ] = await Promise.all([
      prisma.donor.count({ where: activeDonorWhere }),
      prisma.donor.count({ where: { ...activeDonorWhere, status: 'ELIGIBLE' } }),
      prisma.donor.count({ where: { ...activeDonorWhere, isAvailable: true } }),
      prisma.bloodDonation.count({ where: { status: DonationStatus.COMPLETED } }),
      prisma.bloodDonation.aggregate({
        where: { status: DonationStatus.COMPLETED },
        _sum: { units: true },
      }),
      prisma.bloodRequest.count(),
      prisma.bloodRequest.count({ where: { urgency: RequestUrgency.URGENT } }),
      prisma.bloodRequest.count({ where: { urgency: RequestUrgency.PENDING } }),
      prisma.bloodRequest.count({ where: { urgency: RequestUrgency.FULFILLED } }),
      prisma.bloodStock.findMany({ orderBy: { bloodGroup: 'asc' } }),
      prisma.appointment.count({ where: { status: AppointmentStatus.SCHEDULED } }),
      prisma.appointment.count({ where: { status: AppointmentStatus.CONFIRMED } }),
      prisma.appointment.count({ where: { status: AppointmentStatus.COMPLETED } }),
      prisma.donor.groupBy({
        by: ['bloodGroup'],
        where: activeDonorWhere,
        _count: { id: true },
      }),
    ]);

    // 2. Filtered entity lists for detailed report tables
    const donorFilter: any = {
      ...activeDonorWhere,
      ...(bloodGroupPrisma ? { bloodGroup: bloodGroupPrisma } : {}),
      ...(hasDateFilter ? { createdAt: dateRange } : {}),
      ...(query.status && ['Eligible', 'Ineligible', 'Pending'].includes(query.status)
        ? { status: toPrismaDonorStatus(query.status) }
        : {}),
    };

    const donationFilter: any = {
      ...(bloodGroupPrisma ? { bloodGroup: bloodGroupPrisma } : {}),
      ...(hasDateFilter ? { donationDate: dateRange } : {}),
      ...(query.status && ['Completed', 'Pending', 'Cancelled'].includes(query.status)
        ? { status: toPrismaDonationStatus(query.status) }
        : { status: DonationStatus.COMPLETED }),
    };

    const requestFilter: any = {
      ...(bloodGroupPrisma ? { bloodGroup: bloodGroupPrisma } : {}),
      ...(hasDateFilter ? { createdAt: dateRange } : {}),
      ...(query.status && ['Urgent', 'Pending', 'Fulfilled', 'Cancelled'].includes(query.status)
        ? { urgency: toPrismaUrgency(query.status) }
        : {}),
    };

    const appointmentFilter: any = {
      ...(bloodGroupPrisma ? { bloodGroup: bloodGroupPrisma } : {}),
      ...(hasDateFilter ? { appointmentDate: dateRange } : {}),
      ...(query.status && ['Scheduled', 'Confirmed', 'Completed', 'Cancelled', 'NoShow'].includes(query.status)
        ? { status: toPrismaAppointmentStatus(query.status) }
        : {}),
    };

    const [donors, donations, requests, appointments] = await Promise.all([
      prisma.donor.findMany({
        where: donorFilter,
        take: 250,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          bloodGroup: true,
          gender: true,
          age: true,
          phone: true,
          district: true,
          thana: true,
          totalDonations: true,
          status: true,
          isAvailable: true,
          lastDonationDate: true,
        },
      }),
      prisma.bloodDonation.findMany({
        where: donationFilter,
        take: 250,
        orderBy: { donationDate: 'desc' },
        include: {
          donor: { select: { name: true } },
          verifiedBy: { select: { name: true } },
        },
      }),
      prisma.bloodRequest.findMany({
        where: requestFilter,
        take: 250,
        orderBy: { createdAt: 'desc' },
        include: {
          assignedDonor: { select: { name: true } },
        },
      }),
      prisma.appointment.findMany({
        where: appointmentFilter,
        take: 250,
        orderBy: { appointmentDate: 'desc' },
      }),
    ]);

    const filteredStocks = bloodGroupPrisma
      ? stocks.filter((s) => s.bloodGroup === bloodGroupPrisma)
      : stocks;

    const allGroups: BloodGroup[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    const donorsByBloodGroup = allGroups.map((group) => {
      const match = bloodGroupCounts.find((item) => fromPrismaBloodGroup(item.bloodGroup) === group);
      return {
        group,
        count: match ? match._count.id : 0,
      };
    });

    return {
      generatedAt: new Date().toISOString(),
      generatedBy: {
        id: currentUser.id,
        name: currentUser.name,
        role: currentUser.role,
      },
      filters: query,
      summary: {
        totalDonors,
        eligibleDonors,
        availableDonors,
        totalDonations,
        totalDonatedUnits: completedUnitsAgg._sum.units || 0,
        totalRequests,
        urgentRequests,
        pendingRequests,
        fulfilledRequests,
        totalAvailableUnits: stocks.reduce((sum, s) => sum + s.availableUnits, 0),
        totalReservedUnits: stocks.reduce((sum, s) => sum + s.reservedUnits, 0),
        scheduledAppointments,
        confirmedAppointments,
        completedAppointments,
      },
      donors: donors.map((d) => ({
        id: d.id,
        name: d.name,
        bloodGroup: fromPrismaBloodGroup(d.bloodGroup),
        gender: fromPrismaGender(d.gender),
        age: d.age,
        phone: d.phone,
        district: d.district,
        thana: d.thana,
        totalDonations: d.totalDonations,
        status: fromPrismaDonorStatus(d.status),
        isAvailable: d.isAvailable,
        lastDonationDate: d.lastDonationDate ? d.lastDonationDate.toISOString().split('T')[0] : null,
      })),
      donations: donations.map((dn) => ({
        id: dn.id,
        donorName: dn.donor.name,
        bloodGroup: fromPrismaBloodGroup(dn.bloodGroup),
        units: dn.units,
        status: fromPrismaDonationStatus(dn.status),
        donationDate: dn.donationDate.toISOString().split('T')[0],
        location: dn.location,
        verifiedByName: dn.verifiedBy?.name || null,
      })),
      requests: requests.map((req) => ({
        id: req.id,
        patientName: req.patientName,
        hospital: req.hospital,
        bloodGroup: fromPrismaBloodGroup(req.bloodGroup),
        units: req.units,
        fulfilledUnits: req.fulfilledUnits,
        urgency: fromPrismaUrgency(req.urgency),
        contactPhone: req.contactPhone,
        assignedDonorName: req.assignedDonor?.name || null,
        createdAt: req.createdAt.toISOString().split('T')[0],
      })),
      inventory: filteredStocks.map((s) => ({
        id: s.id,
        bloodGroup: fromPrismaBloodGroup(s.bloodGroup),
        availableUnits: s.availableUnits,
        reservedUnits: s.reservedUnits,
        status: fromPrismaStockStatus(s.status),
        lastUpdated: s.updatedAt.toISOString().split('T')[0],
      })),
      appointments: appointments.map((apt) => ({
        id: apt.id,
        donorId: apt.donorId,
        bloodRequestId: apt.bloodRequestId,
        donorName: apt.donorName,
        donorPhone: apt.donorPhone,
        bloodGroup: fromPrismaBloodGroup(apt.bloodGroup),
        appointmentDate: apt.appointmentDate.toISOString().split('T')[0],
        appointmentTime: apt.appointmentTime,
        location: apt.location,
        status: fromPrismaAppointmentStatus(apt.status),
        notes: apt.notes,
        createdAt: apt.createdAt.toISOString(),
      })),
      donorsByBloodGroup,
    };
  }
}
