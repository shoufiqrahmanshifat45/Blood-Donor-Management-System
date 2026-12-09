import {
  DashboardSummaryData,
  SearchDonorsQuery,
  CreateDonorDto,
  UpdateDonorDto,
  BloodStockItem,
  BloodRequestItem,
  CreateBloodRequestDto,
  CreateAppointmentDto,
  AppointmentItem,
  AppointmentStatus,
  ApiResponse,
  DonationItem,
  CreateDonationDto,
  UpdateDonationDto,
  NotificationItem,
  ReportExportQuery,
  ReportExportData,
  BdDivision,
  BdDistrict,
  BdUpazila,
  BdUnion,
  MemberAddress,
} from '../types/api';

import { DetailedDonor, DetailedAppointment } from '../data/mockData';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

export class ApiError extends Error {
  status?: number;
  details?: Array<{ field: string; message: string }>;

  constructor(message: string, status?: number, details?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${BASE_URL}${endpoint}`;
  const token = typeof window !== 'undefined' ? localStorage.getItem('bdms_token') : null;
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include', // Sends and receives HttpOnly session cookies
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      const message =
        errorBody.error ||
        errorBody.message ||
        `HTTP error ${response.status}: ${response.statusText}`;
      throw new ApiError(message, response.status, errorBody.details);
    }

    const json: ApiResponse<T> = await response.json();
    return json.data;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    // If backend server is unreachable
    const msg = (error as Error).message || '';
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
      throw new ApiError(
        import.meta.env.DEV
          ? 'Unable to reach backend server. Please verify that the Express backend is running on http://localhost:5000 and PostgreSQL is accessible.'
          : 'Unable to reach the backend API server. It may be waking up or temporarily unavailable—please try again in a moment.',
        503
      );
    }
    throw new ApiError(msg, 500);
  }
}

async function requestFull<T>(endpoint: string, options: RequestInit = {}): Promise<ApiResponse<T> & { meta?: any }> {
  const url = `${BASE_URL}${endpoint}`;
  const token = typeof window !== 'undefined' ? localStorage.getItem('bdms_token') : null;
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      const message =
        errorBody.error ||
        errorBody.message ||
        `HTTP error ${response.status}: ${response.statusText}`;
      throw new ApiError(message, response.status, errorBody.details);
    }

    return await response.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const msg = (error as Error).message || '';
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
      throw new ApiError(
        import.meta.env.DEV
          ? 'Unable to reach backend server. Please verify that the Express backend is running and PostgreSQL is accessible.'
          : 'Unable to reach the backend API server. Please try again in a moment.',
        503
      );
    }
    throw new ApiError(msg, 500);
  }
}

export const api = {
  /**
   * Check PostgreSQL database connection and server health
   */
  async checkHealth(): Promise<{ status: string; database: string }> {
    try {
      return await request<{ status: string; database: string }>('/health');
    } catch {
      return { status: 'offline', database: 'disconnected' };
    }
  },

  /**
   * Fetch aggregated dashboard summary data from PostgreSQL database
   */
  async getDashboardSummary(): Promise<DashboardSummaryData> {
    const live = await request<DashboardSummaryData>('/dashboard');
    return live;
  },

  /**
   * Search and filter donors in PostgreSQL database
   */
  async searchDonors(query: SearchDonorsQuery): Promise<{ donors: DetailedDonor[]; total: number }> {
    const params = new URLSearchParams();
    if (query.bloodGroup && query.bloodGroup !== 'ALL') params.append('bloodGroup', query.bloodGroup);
    if (query.district && query.district !== 'ALL') params.append('district', query.district);
    if (query.thana && query.thana !== 'ALL') params.append('thana', query.thana);
    if (query.status && (query.status as string) !== 'ALL') params.append('status', query.status);
    if (query.isAvailable !== undefined && query.isAvailable !== 'ALL') {
      params.append('isAvailable', String(query.isAvailable));
    }
    if (query.search) params.append('search', query.search);
    if (query.page) params.append('page', String(query.page));
    if (query.limit) params.append('limit', String(query.limit || 50));

    const qs = params.toString();
    try {
      const serverResult = await requestFull<any[]>(`/donors${qs ? `?${qs}` : ''}`);
      const donorsList: any[] = Array.isArray(serverResult.data) ? serverResult.data : [];

      const normalized: DetailedDonor[] = donorsList.map((d: any) => ({
        id: d.id,
        userId: d.userId ?? null,
        name: d.name,
        bloodGroup: d.bloodGroup,
        gender: d.gender || 'Male',
        age: typeof d.age === 'number' ? d.age : 25,
        phone: d.phone,
        email: d.email || '',
        district: d.district || 'Dhaka',
        thana: d.thana || 'Central',
        address: d.address ?? null,
        lastDonationDate: d.lastDonationDate || null,
        nextEligibleDate: d.nextEligibleDate || null,
        totalDonations: typeof d.totalDonations === 'number' ? d.totalDonations : 0,
        status: d.status || 'Eligible',
        isAvailable: d.isAvailable !== undefined ? Boolean(d.isAvailable) : true,
        weightKg: typeof d.weightKg === 'number' ? d.weightKg : 65,
        readyForEmergency: d.readyForEmergency !== undefined ? d.readyForEmergency : true,
        notes: d.ineligibilityReason || d.notes,
      }));

      return {
        donors: normalized,
        total: serverResult?.meta?.total ?? normalized.length,
      };
    } catch (error) {
      console.warn('⚠️ Database query for donors failed:', (error as Error).message);
      return { donors: [], total: 0 };
    }
  },

  /**
   * Get donor by ID from PostgreSQL database (including full history for modal)
   */
  async getDonorDetails(id: string): Promise<any | null> {
    try {
      return await request<any>(`/donors/${id}`);
    } catch {
      return null;
    }
  },

  /**
   * Get donor by ID from PostgreSQL database
   */
  async getDonorById(id: string): Promise<DetailedDonor | null> {
    try {
      const res = await request<any>(`/donors/${id}`);
      if (res && res.id) {
        return {
          id: res.id,
          name: res.name,
          bloodGroup: res.bloodGroup,
          gender: res.gender || 'Male',
          age: typeof res.age === 'number' ? res.age : 25,
          phone: res.phone,
          email: res.email || '',
          district: res.district || 'Dhaka',
          thana: res.thana || 'Central',
          lastDonationDate: res.lastDonationDate || null,
          totalDonations: typeof res.totalDonations === 'number' ? res.totalDonations : 0,
          status: res.status || 'Eligible',
          weightKg: typeof res.weightKg === 'number' ? res.weightKg : 65,
          readyForEmergency: res.readyForEmergency !== undefined ? res.readyForEmergency : true,
          notes: res.ineligibilityReason || res.notes,
        };
      }
    } catch {}
    return null;
  },

  /**
   * Register a new donor into PostgreSQL database.
   */
  async createDonor(dto: CreateDonorDto): Promise<DetailedDonor> {
    const created = await request<any>('/donors', {
      method: 'POST',
      body: JSON.stringify(dto),
    });

    return {
      id: created.id,
      name: created.name,
      bloodGroup: created.bloodGroup,
      gender: created.gender || dto.gender || 'Male',
      age: created.age || dto.age || 25,
      phone: created.phone || dto.phone,
      email: created.email || dto.email || '',
      district: created.district || dto.district,
      thana: created.thana || dto.thana,
      lastDonationDate: created.lastDonationDate || dto.lastDonationDate || null,
      totalDonations: typeof created.totalDonations === 'number' ? created.totalDonations : (dto.totalDonations || 0),
      status: created.status || 'Eligible',
      weightKg: created.weightKg || dto.weightKg || 65,
      readyForEmergency: created.readyForEmergency !== undefined ? created.readyForEmergency : true,
    };
  },

  /**
   * Update existing donor profile in PostgreSQL database
   */
  async updateDonor(id: string, data: Partial<Omit<CreateDonorDto, 'address' | 'email' | 'weightKg' | 'lastDonationDate' | 'totalDonations'> & UpdateDonorDto>): Promise<DetailedDonor> {
    const updated = await request<any>(`/donors/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });

    return {
      id: updated.id,
      name: updated.name,
      bloodGroup: updated.bloodGroup,
      gender: updated.gender || 'Male',
      age: typeof updated.age === 'number' ? updated.age : 25,
      phone: updated.phone,
      email: updated.email || '',
      district: updated.district,
      thana: updated.thana,
      address: updated.address ?? null,
      lastDonationDate: updated.lastDonationDate || null,
      totalDonations: typeof updated.totalDonations === 'number' ? updated.totalDonations : 0,
      status: updated.status || 'Eligible',
      isAvailable: updated.isAvailable !== undefined ? Boolean(updated.isAvailable) : true,
      weightKg: typeof updated.weightKg === 'number' ? updated.weightKg : 65,
      readyForEmergency: updated.readyForEmergency !== undefined ? updated.readyForEmergency : true,
      notes: updated.ineligibilityReason || updated.notes,
    };
  },

  /**
   * Delete or safely archive donor profile in PostgreSQL database
   */
  async deleteDonor(id: string): Promise<{ softDeleted?: boolean; message: string }> {
    const res = await requestFull<any>(`/donors/${id}`, {
      method: 'DELETE',
    });
    return {
      softDeleted: res.data?.softDeleted,
      message: res.message || res.data?.message || 'Donor deleted successfully.',
    };
  },

  /**
   * Adjust Blood Stock units in PostgreSQL
   */
  async updateBloodStock(bloodGroup: string, deltaUnits: number): Promise<BloodStockItem> {
    return await request<BloodStockItem>(`/blood-stock/${encodeURIComponent(bloodGroup)}`, {
      method: 'PATCH',
      body: JSON.stringify({ deltaUnits }),
    });
  },

  /**
   * Get blood stock levels from PostgreSQL
   */
  async getBloodStock(): Promise<BloodStockItem[]> {
    try {
      const stock = await request<BloodStockItem[]>('/blood-stock');
      if (Array.isArray(stock)) return stock;
      return [];
    } catch {
      return [];
    }
  },

  /**
   * Get blood requests from PostgreSQL
   */
  async getRecentRequests(): Promise<BloodRequestItem[]> {
    try {
      const res = await request<BloodRequestItem[]>('/blood-requests');
      if (Array.isArray(res)) return res;
      return [];
    } catch (err) {
      console.warn('⚠️ Could not load blood requests from PostgreSQL:', (err as Error).message);
      return [];
    }
  },

  /**
   * Query blood requests with filters from PostgreSQL
   */
  async getBloodRequests(query?: {
    urgency?: string;
    bloodGroup?: string;
    hospital?: string;
    requesterId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{ requests: BloodRequestItem[]; total: number }> {
    try {
      const params = new URLSearchParams();
      if (query?.urgency && query.urgency !== 'ALL') params.append('urgency', query.urgency);
      if (query?.bloodGroup && query.bloodGroup !== 'ALL') params.append('bloodGroup', query.bloodGroup);
      if (query?.hospital) params.append('hospital', query.hospital);
      if (query?.requesterId) params.append('requesterId', query.requesterId);
      if (query?.search) params.append('search', query.search);
      if (query?.page) params.append('page', String(query.page));
      if (query?.limit) params.append('limit', String(query.limit));
      const qs = params.toString();
      const res = await requestFull<BloodRequestItem[]>(`/blood-requests${qs ? `?${qs}` : ''}`);
      const list = Array.isArray(res.data) ? res.data : [];
      return { requests: list, total: res.meta?.total ?? list.length };
    } catch {
      return { requests: [], total: 0 };
    }
  },

  /**
   * Submit a new blood request to PostgreSQL.
   */
  async createBloodRequest(dto: CreateBloodRequestDto): Promise<BloodRequestItem> {
    return await request<BloodRequestItem>('/blood-requests', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  /**
   * Update blood request details or assigned donor in PostgreSQL
   */
  async updateBloodRequest(
    id: string,
    dto: Partial<CreateBloodRequestDto & { assignedDonorId?: string | null; fulfilledUnits?: number; requiredDate?: string | null; contactName?: string | null }>
  ): Promise<BloodRequestItem> {
    return await request<BloodRequestItem>(`/blood-requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
  },

  /**
   * Delete a blood request
   */
  async deleteBloodRequest(id: string): Promise<void> {
    await request(`/blood-requests/${id}`, {
      method: 'DELETE',
    });
  },

  /**
   * Update blood request urgency/status in PostgreSQL
   */
  async updateBloodRequestStatus(id: string, status: 'Urgent' | 'Pending' | 'Fulfilled' | 'Cancelled'): Promise<void> {
    await request(`/blood-requests/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  /**
   * Get appointments from PostgreSQL
   */
  async getAppointments(): Promise<DetailedAppointment[]> {
    try {
      const res = await request<DetailedAppointment[]>('/appointments');
      if (Array.isArray(res)) return res;
      return [];
    } catch (err) {
      console.warn('⚠️ Could not load appointments from PostgreSQL:', (err as Error).message);
      return [];
    }
  },

  /**
   * Book a blood donation appointment in PostgreSQL.
   */
  async bookAppointment(dto: CreateAppointmentDto): Promise<DetailedAppointment> {
    const created = await request<AppointmentItem>('/appointments', {
      method: 'POST',
      body: JSON.stringify(dto),
    });

    return {
      id: created.id,
      donorId: created.donorId,
      bloodRequestId: created.bloodRequestId,
      donorName: created.donorName,
      donorPhone: created.donorPhone,
      bloodGroup: created.bloodGroup,
      appointmentDate: created.appointmentDate,
      appointmentTime: created.appointmentTime,
      location: created.location,
      status: created.status,
      notes: created.notes ?? undefined,
    };
  },

  /**
   * Schedule appointment alias
   */
  async createAppointment(dto: CreateAppointmentDto): Promise<DetailedAppointment> {
    return this.bookAppointment(dto);
  },

  /**
   * Reschedule or edit appointment details
   */
  async updateAppointment(
    id: string,
    dto: {
      appointmentDate?: string;
      appointmentTime?: string;
      location?: string;
      status?: AppointmentStatus;
      bloodRequestId?: string | null;
      notes?: string | null;
    }
  ): Promise<DetailedAppointment> {
    return await request<DetailedAppointment>(`/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
  },

  /**
   * Update appointment status in PostgreSQL
   */
  async updateAppointmentStatus(id: string, status: AppointmentStatus): Promise<void> {
    await request(`/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  /**
   * Delete appointment in PostgreSQL
   */
  async deleteAppointment(id: string): Promise<void> {
    await request(`/appointments/${id}`, {
      method: 'DELETE',
    });
  },

  /**
   * Get donation records from PostgreSQL
   */
  async getDonations(query?: {
    donorId?: string;
    bloodGroup?: string;
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<DonationItem[]> {
    try {
      const params = new URLSearchParams();
      if (query?.donorId) params.append('donorId', query.donorId);
      if (query?.bloodGroup && query.bloodGroup !== 'ALL') params.append('bloodGroup', query.bloodGroup);
      if (query?.status && query.status !== 'ALL') params.append('status', query.status);
      if (query?.search) params.append('search', query.search);
      if (query?.page) params.append('page', String(query.page));
      if (query?.limit) params.append('limit', String(query.limit));
      const qs = params.toString();
      const res = await request<DonationItem[]>(`/donations${qs ? `?${qs}` : ''}`);
      if (Array.isArray(res)) return res;
      return [];
    } catch (err) {
      console.warn('⚠️ Could not load donations from PostgreSQL:', (err as Error).message);
      return [];
    }
  },

  /**
   * Record a verified blood donation in PostgreSQL
   */
  async recordDonation(dto: CreateDonationDto): Promise<DonationItem> {
    return await request<DonationItem>('/donations', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  /**
   * Update existing donation record in PostgreSQL
   */
  async updateDonation(id: string, dto: UpdateDonationDto): Promise<DonationItem> {
    return await request<DonationItem>(`/donations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
  },

  /**
   * Real notifications & Admin communication APIs
   */
  async getNotifications(filters?: {
    scope?: 'admin' | 'member';
    category?: string;
    status?: 'all' | 'unread' | 'read';
    donorId?: string;
    bloodRequestId?: string;
  }): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    const params = new URLSearchParams();
    if (filters?.scope) params.append('scope', filters.scope);
    if (filters?.category && filters.category !== 'ALL') params.append('category', filters.category);
    if (filters?.status) params.append('status', filters.status);
    if (filters?.donorId) params.append('donorId', filters.donorId);
    if (filters?.bloodRequestId) params.append('bloodRequestId', filters.bloodRequestId);
    const qs = params.toString();
    const res = await requestFull<NotificationItem[]>(`/notifications${qs ? `?${qs}` : ''}`);
    return {
      notifications: Array.isArray(res.data) ? res.data : [],
      unreadCount: (res.meta as any)?.unreadCount ?? 0,
    };
  },

  async getMemberNotifications(filters?: {
    category?: string;
    status?: 'all' | 'unread' | 'read';
  }): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    const params = new URLSearchParams();
    if (filters?.category && filters.category !== 'ALL') params.append('category', filters.category);
    if (filters?.status) params.append('status', filters.status);
    const qs = params.toString();
    const res = await requestFull<NotificationItem[]>(`/notifications/member${qs ? `?${qs}` : ''}`);
    return {
      notifications: Array.isArray(res.data) ? res.data : [],
      unreadCount: (res.meta as any)?.unreadCount ?? 0,
    };
  },

  async getAdminNotifications(filters?: {
    category?: string;
    status?: 'all' | 'unread' | 'read';
  }): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    const params = new URLSearchParams();
    if (filters?.category && filters.category !== 'ALL') params.append('category', filters.category);
    if (filters?.status) params.append('status', filters.status);
    const qs = params.toString();
    const res = await requestFull<NotificationItem[]>(`/notifications/admin${qs ? `?${qs}` : ''}`);
    return {
      notifications: Array.isArray(res.data) ? res.data : [],
      unreadCount: (res.meta as any)?.unreadCount ?? 0,
    };
  },

  async getNotificationMessageHistory(filters?: {
    donorId?: string;
    bloodRequestId?: string;
  }): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    const params = new URLSearchParams();
    if (filters?.donorId) params.append('donorId', filters.donorId);
    if (filters?.bloodRequestId) params.append('bloodRequestId', filters.bloodRequestId);
    const qs = params.toString();
    const res = await requestFull<NotificationItem[]>(`/notifications/messages/history${qs ? `?${qs}` : ''}`);
    return {
      notifications: Array.isArray(res.data) ? res.data : [],
      unreadCount: (res.meta as any)?.unreadCount ?? 0,
    };
  },

  async getUnreadNotificationCounts(): Promise<{ memberUnreadCount: number; adminUnreadCount: number }> {
    return await request<{ memberUnreadCount: number; adminUnreadCount: number }>('/notifications/unread-count');
  },

  async markNotificationRead(id: string): Promise<void> {
    await request(`/notifications/${id}/read`, { method: 'PATCH' });
  },

  async markAllNotificationsRead(scope?: 'admin' | 'member'): Promise<void> {
    const qs = scope ? `?scope=${scope}` : '';
    await request(`/notifications/mark-all-read${qs}`, { method: 'POST' });
  },

  async sendMemberOrAnnouncement(payload: {
    mode: 'DIRECT_MEMBER' | 'ELIGIBLE_DONOR_GROUP' | 'ALL_MEMBERS';
    recipientUserId?: string;
    bloodGroup?: string;
    district?: string;
    bloodRequestId?: string;
    appointmentId?: string;
    title: string;
    message: string;
    category?: 'ADMIN_MESSAGE' | 'SYSTEM_ANNOUNCEMENT';
  }): Promise<{ notifications: NotificationItem[]; message: string; count: number }> {
    const res = await requestFull<NotificationItem[]>('/notifications/send-member', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      notifications: Array.isArray(res.data) ? res.data : [],
      count: (res.meta as any)?.count ?? 0,
      message: res.message || 'Message recorded.',
    };
  },

  async sendDonorMessage(payload: {
    donorId: string;
    title: string;
    message: string;
    channel?: 'IN_APP' | 'EMAIL';
  }): Promise<{ notification: NotificationItem; message: string }> {
    const res = await requestFull<NotificationItem>('/notifications/send-donor', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      notification: res.data,
      message: res.message || 'Message recorded.',
    };
  },

  async sendBloodRequestMessage(payload: {
    bloodRequestId: string;
    title: string;
    message: string;
    target?: 'REQUESTER' | 'ASSIGNED_DONOR' | 'BOTH';
  }): Promise<{ notifications: NotificationItem[]; message: string }> {
    const res = await requestFull<NotificationItem[]>('/notifications/send-request', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      notifications: Array.isArray(res.data) ? res.data : [],
      message: res.message || 'Message recorded.',
    };
  },

  /**
   * Real database-backed Report Export Data
   */
  async getReportExportData(query: ReportExportQuery): Promise<ReportExportData> {
    const params = new URLSearchParams();
    params.append('reportType', query.reportType);
    if (query.startDate) params.append('startDate', query.startDate);
    if (query.endDate) params.append('endDate', query.endDate);
    if (query.bloodGroup && query.bloodGroup !== 'ALL') params.append('bloodGroup', query.bloodGroup);
    if (query.status && query.status !== 'ALL') params.append('status', query.status);
    return await request<ReportExportData>(`/reports/export-data?${params.toString()}`);
  },

  /**
   * Register a new user account with secure password hashing and HttpOnly session cookie
   */
  async register(data: { name: string; email: string; password: string; phone?: string; role?: string }): Promise<{
    user: any;
    token: string;
    verification?: {
      success: boolean;
      challengeId: string;
      maskedEmail: string;
      expiresInSeconds: number;
      cooldownSeconds?: number;
      delivered: boolean;
      acceptedByProvider?: boolean;
      provider: string;
      providerConfigured: boolean;
      message: string;
    };
  }> {
    const result = await request<{ user: any; token: string; verification?: any }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (result && result.token && typeof window !== 'undefined') {
      localStorage.setItem('bdms_token', result.token);
    }
    return result;
  },

  /**
   * Login with email and password, establishing HttpOnly session cookie
   */
  async login(data: { email: string; password: string }): Promise<{ user: any; token: string }> {
    const result = await request<{ user: any; token: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (result && result.token && typeof window !== 'undefined') {
      localStorage.setItem('bdms_token', result.token);
    }
    return result;
  },

  /**
   * Logout user, clearing server session cookie and local token
   */
  async logout(): Promise<void> {
    try {
      await request('/auth/logout', { method: 'POST' });
    } finally {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('bdms_token');
      }
    }
  },

  /**
   * Retrieve current authenticated user profile
   */
  async getCurrentUser(): Promise<any | null> {
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('bdms_token') : null;
      if (!token) {
        return null;
      }
      return await request<any>('/auth/me');
    } catch {
      return null;
    }
  },

  /**
   * Update profile fields (name, phone, avatarUrl, dateOfBirth, gender, addresses)
   * and optional linked donor details
   */
  async updateProfile(data: {
    name?: string;
    email?: string;
    phone?: string | null;
    avatarUrl?: string | null;
    dateOfBirth?: string | null;
    gender?: string | null;
    role?: string;
    presentAddress?: MemberAddress;
    permanentAddress?: MemberAddress;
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
  }): Promise<any> {
    return await request<any>('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  /**
   * Step 1 of Change Email: checks availability and dispatches verification challenge to new email
   */
  async initiateEmailChange(newEmail: string): Promise<{
    success: boolean;
    challengeId: string;
    maskedEmail: string;
    expiresInSeconds: number;
    delivered: boolean;
    provider: string;
    providerConfigured: boolean;
    message: string;
  }> {
    return await request<any>('/auth/email-change/initiate', {
      method: 'POST',
      body: JSON.stringify({ newEmail }),
    });
  },

  /**
   * Step 2 of Change Email: verifies 6-digit code and updates member email atomically
   */
  async verifyEmailChange(data: { challengeId: string; code: string }): Promise<{
    user: any;
    token: string;
    message: string;
  }> {
    const result = await request<{ user: any; token: string; message: string }>('/auth/email-change/verify', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (result && result.token && typeof window !== 'undefined') {
      localStorage.setItem('bdms_token', result.token);
    }
    return result;
  },

  /**
   * Bangladesh administrative location APIs
   */
  async getDivisions(): Promise<BdDivision[]> {
    return await request<BdDivision[]>('/locations/divisions');
  },

  async getDistricts(divisionId?: number): Promise<BdDistrict[]> {
    const qs = divisionId ? `?divisionId=${divisionId}` : '';
    return await request<BdDistrict[]>(`/locations/districts${qs}`);
  },

  async getUpazilas(districtId?: number): Promise<BdUpazila[]> {
    const qs = districtId ? `?districtId=${districtId}` : '';
    return await request<BdUpazila[]>(`/locations/upazilas${qs}`);
  },

  async getUnions(upazilaId: number): Promise<BdUnion[]> {
    return await request<BdUnion[]>(`/locations/unions?upazilaId=${upazilaId}`);
  },

  /**
   * Change password securely
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
    return await request<{ message: string }>('/auth/change-password', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  /**
   * Step 1 of Organization Admin Sign In: Validates credentials and administrative eligibility,
   * triggering a single-use verification challenge
   */
  async initiateOrganizationLogin(data: { email: string; password: string }): Promise<{
    success: boolean;
    challengeId: string;
    maskedEmail: string;
    expiresInSeconds: number;
    cooldownSeconds?: number;
    delivered: boolean;
    acceptedByProvider?: boolean;
    provider: string;
    providerConfigured: boolean;
    message: string;
  }> {
    return await request<any>('/auth/organization/initiate', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /**
   * Step 2 of Organization Admin Sign In: Verifies 6-digit challenge code and establishes admin session
   */
  async verifyOrganizationLogin(data: { challengeId: string; code: string }): Promise<{
    user: any;
    token: string;
  }> {
    const result = await request<{ user: any; token: string }>('/auth/organization/verify', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (result && result.token && typeof window !== 'undefined') {
      localStorage.setItem('bdms_token', result.token);
    }
    return result;
  },

  /**
   * Verify newly registered member email using single-use 6-digit code
   */
  async verifyMemberEmail(data: { challengeId?: string; code: string }): Promise<{
    user: any;
    token: string;
    message: string;
  }> {
    const result = await request<{ user: any; token: string; message: string }>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (result && result.token && typeof window !== 'undefined') {
      localStorage.setItem('bdms_token', result.token);
    }
    return result;
  },

  /**
   * Resend verification code across registration, organization login, password reset, and email change
   */
  async resendVerificationCode(data: {
    purpose: 'ADMIN_LOGIN' | 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' | 'EMAIL_CHANGE';
    challengeId?: string;
    email?: string;
  }): Promise<{
    success: boolean;
    challengeId?: string;
    maskedEmail?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    delivered: boolean;
    acceptedByProvider?: boolean;
    provider: string;
    providerConfigured: boolean;
    message: string;
  }> {
    return await request<any>('/auth/resend-code', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  /**
   * Initiate password recovery
   */
  async forgotPassword(email: string): Promise<{
    success: boolean;
    challengeId?: string;
    maskedEmail?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    delivered?: boolean;
    acceptedByProvider?: boolean;
    provider?: string;
    providerConfigured?: boolean;
    message: string;
  }> {
    return await request<any>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  /**
   * Complete password recovery with verified code
   */
  async resetPassword(data: {
    challengeId?: string;
    email?: string;
    code: string;
    newPassword: string;
  }): Promise<{
    success: boolean;
    message: string;
  }> {
    return await request<any>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
};
