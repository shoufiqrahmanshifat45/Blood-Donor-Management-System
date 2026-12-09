/**
 * Shared Type Definitions & API Contracts
 * Blood Donor Management System
 * Shared across frontend (React/Vite) and backend (Express/Prisma)
 */

export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';

export type Gender = 'Male' | 'Female' | 'Other';

export type BloodStockStatus = 'Good' | 'Low' | 'Critical';

export type RequestUrgency = 'Urgent' | 'Pending' | 'Fulfilled' | 'Cancelled';

export type AppointmentStatus = 'Scheduled' | 'Confirmed' | 'Completed' | 'Cancelled' | 'NoShow';

export type DonationStatus = 'Completed' | 'Pending' | 'Cancelled';

export type DonorStatus = 'Eligible' | 'Ineligible' | 'Pending';

export interface BdDivision {
  id: number;
  name: string;
  bnName: string;
  bbsCode?: string | null;
}

export interface BdDistrict {
  id: number;
  divisionId: number;
  name: string;
  bnName: string;
  bbsCode?: string | null;
}

export interface BdUpazila {
  id: number;
  districtId: number;
  name: string;
  bnName: string;
  areaType: 'UPAZILA' | 'CITY_CORPORATION' | 'METRO_THANA' | string;
  bbsCode?: string | null;
}

export interface BdUnion {
  id: number;
  upazilaId: number;
  name: string;
  bnName: string;
  bbsCode?: string | null;
}

export interface MemberAddress {
  divisionId?: number | null;
  divisionName?: string | null;
  districtId?: number | null;
  districtName?: string | null;
  upazilaId?: number | null;
  upazilaName?: string | null;
  unionId?: number | null;
  unionName?: string | null;
  villageArea?: string | null;
  houseRoad?: string | null;
  postalCode?: string | null;
  details?: string | null;
}

// ==========================================
// Domain Entities
// ==========================================

export interface Donor {
  id: string;
  userId?: string | null;
  name: string;
  bloodGroup: BloodGroup;
  gender: Gender;
  age: number;
  phone: string;
  email?: string | null;
  district: string;
  thana: string;
  address?: string | null;
  weightKg?: number | null;
  lastDonationDate?: string | null;
  totalDonations: number;
  status: DonorStatus;
  isAvailable?: boolean;
  readyForEmergency?: boolean;
  nextEligibleDate?: string | null;
  ineligibilityReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BloodStockItem {
  id: string;
  bloodGroup: BloodGroup;
  availableUnits: number;
  reservedUnits: number;
  status: BloodStockStatus;
  lastUpdated: string;
}

export interface BloodRequestItem {
  id: string;
  patientName: string;
  hospital: string;
  bloodGroup: BloodGroup;
  units: number;
  urgency: RequestUrgency;
  timeAgo: string;
  contactPhone: string;
  notes?: string | null;
  requiredDate?: string | null;
  fulfilledUnits?: number;
  assignedDonorId?: string | null;
  assignedDonor?: {
    id: string;
    name: string;
    bloodGroup: BloodGroup;
    phone: string;
  } | null;
  createdAt: string;
}

export interface AppointmentItem {
  id: string;
  donorId?: string | null;
  bloodRequestId?: string | null;
  donorName: string;
  donorPhone: string;
  bloodGroup: BloodGroup;
  appointmentDate: string;
  appointmentTime: string;
  location: string;
  status: AppointmentStatus;
  notes?: string | null;
  createdAt?: string;
}

export interface StatMetric {
  id: string;
  title: string;
  value: string | number;
  change: string;
  isPositive: boolean;
  comparisonText: string;
}

export interface DonorsByBloodGroupPoint {
  group: BloodGroup;
  count: number;
}

export interface GenderDistributionPoint {
  gender: Gender;
  percentage: number;
  count: number;
  color: string;
}

export interface DonorTrendPoint {
  month: string;
  newDonors: number;
  totalDonors: number;
}

// ==========================================
// Dashboard Aggregation DTO
// ==========================================

export interface DashboardSummaryData {
  stats: StatMetric[];
  donorsByBloodGroup: DonorsByBloodGroupPoint[];
  genderDistribution: GenderDistributionPoint[];
  totalDonorsCount: string;
  bloodStock: BloodStockItem[];
  donorRegistrationTrends: DonorTrendPoint[];
  recentBloodRequests: BloodRequestItem[];
}

// ==========================================
// API Request DTOs
// ==========================================

export interface CreateDonorDto {
  name: string;
  bloodGroup: BloodGroup;
  gender: Gender;
  age: number;
  phone: string;
  email?: string;
  district: string;
  thana: string;
  address?: string;
  weightKg?: number;
  lastDonationDate?: string;
  totalDonations?: number;
  readyForEmergency?: boolean;
  isAvailable?: boolean;
}

export interface UpdateDonorDto {
  name?: string;
  bloodGroup?: BloodGroup;
  gender?: Gender;
  age?: number;
  phone?: string;
  email?: string | null;
  district?: string;
  thana?: string;
  address?: string | null;
  status?: DonorStatus;
  isAvailable?: boolean;
  readyForEmergency?: boolean;
  weightKg?: number | null;
  totalDonations?: number;
  lastDonationDate?: string | null;
  nextEligibleDate?: string | null;
  ineligibilityReason?: string | null;
}

export interface CreateBloodRequestDto {
  patientName: string;
  hospital: string;
  bloodGroup: BloodGroup;
  units: number;
  urgency: RequestUrgency;
  contactPhone: string;
  notes?: string;
}

export interface CreateAppointmentDto {
  donorId?: string;
  bloodRequestId?: string;
  donorName: string;
  donorPhone: string;
  bloodGroup: BloodGroup;
  appointmentDate: string;
  appointmentTime: string;
  location: string;
  status?: AppointmentStatus;
  notes?: string;
}

export interface SearchDonorsQuery {
  bloodGroup?: string;
  district?: string;
  thana?: string;
  search?: string;
  isAvailable?: boolean | string;
  status?: DonorStatus;
  page?: number;
  limit?: number;
}

export interface DonationItem {
  id: string;
  donorId: string;
  donorName?: string;
  donor?: {
    id: string;
    name: string;
    phone: string;
    bloodGroup: BloodGroup;
  };
  bloodRequestId?: string | null;
  appointmentId?: string | null;
  bloodGroup: BloodGroup;
  units: number;
  status?: DonationStatus;
  donationDate: string;
  location: string;
  notes?: string | null;
  verifiedById?: string | null;
  verifiedBy?: {
    id: string;
    name: string;
    role: string;
  } | null;
  createdAt?: string;
}

export interface CreateDonationDto {
  donorId: string;
  bloodRequestId?: string;
  appointmentId?: string;
  bloodGroup: BloodGroup;
  units?: number;
  status?: DonationStatus;
  donationDate?: string;
  location: string;
  notes?: string;
}

export interface UpdateDonationDto {
  status?: DonationStatus;
  location?: string;
  donationDate?: string;
  notes?: string | null;
}

export type NotificationAudience = 'ADMIN' | 'MEMBER' | 'ALL_MEMBERS';

export type NotificationCategory =
  | 'DONOR_REGISTRATION'
  | 'BLOOD_REQUEST'
  | 'EMERGENCY_ALERT'
  | 'REQUEST_UPDATE'
  | 'DONOR_OPPORTUNITY'
  | 'DONOR_AVAILABILITY'
  | 'APPOINTMENT_UPDATE'
  | 'DONATION_UPDATE'
  | 'ADMIN_MESSAGE'
  | 'SYSTEM_ANNOUNCEMENT';

export interface NotificationItem {
  id: string;
  userId?: string | null;
  senderId?: string | null;
  donorId?: string | null;
  bloodRequestId?: string | null;
  appointmentId?: string | null;
  audience: NotificationAudience;
  category: NotificationCategory;
  targetRole?: string | null;
  channel: string;
  deliveryStatus: string;
  recipientLabel?: string | null;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  readAt?: string | null;
  metadata?: Record<string, any> | null;
  relatedEntityId?: string | null;
  relatedEntityType?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type ReportType =
  | 'SUMMARY'
  | 'DONORS'
  | 'DONATIONS'
  | 'REQUESTS'
  | 'INVENTORY'
  | 'APPOINTMENTS';

export interface ReportExportQuery {
  reportType: ReportType;
  startDate?: string;
  endDate?: string;
  bloodGroup?: string;
  status?: string;
}

export interface ReportExportData {
  generatedAt: string;
  generatedBy: {
    id: string;
    name: string;
    role: string;
  };
  filters: ReportExportQuery;
  summary: {
    totalDonors: number;
    eligibleDonors: number;
    availableDonors: number;
    totalDonations: number;
    totalDonatedUnits: number;
    totalRequests: number;
    urgentRequests: number;
    pendingRequests: number;
    fulfilledRequests: number;
    totalAvailableUnits: number;
    totalReservedUnits: number;
    scheduledAppointments: number;
    confirmedAppointments: number;
    completedAppointments: number;
  };
  donors: Array<{
    id: string;
    name: string;
    bloodGroup: BloodGroup;
    gender: Gender;
    age: number;
    phone: string;
    district: string;
    thana: string;
    totalDonations: number;
    status: DonorStatus;
    isAvailable: boolean;
    lastDonationDate: string | null;
  }>;
  donations: Array<{
    id: string;
    donorName: string;
    bloodGroup: BloodGroup;
    units: number;
    status: DonationStatus;
    donationDate: string;
    location: string;
    verifiedByName: string | null;
  }>;
  requests: Array<{
    id: string;
    patientName: string;
    hospital: string;
    bloodGroup: BloodGroup;
    units: number;
    fulfilledUnits: number;
    urgency: RequestUrgency;
    contactPhone: string;
    assignedDonorName: string | null;
    createdAt: string;
  }>;
  inventory: BloodStockItem[];
  appointments: AppointmentItem[];
  donorsByBloodGroup: DonorsByBloodGroupPoint[];
}

// ==========================================
// Standard API Envelope
// ==========================================

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  error?: string;
  meta?: {
    total?: number;
    page?: number;
    limit?: number;
    timestamp: string;
  };
}
