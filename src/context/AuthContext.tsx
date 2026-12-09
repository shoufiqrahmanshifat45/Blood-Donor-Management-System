import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';
import { MemberAddress } from '../types/api';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  presentAddress?: MemberAddress | null;
  sameAsPresentAddress?: boolean;
  permanentAddress?: MemberAddress | null;
  donorProfile?: {
    id: string;
    bloodGroup: string;
    gender: string;
    age: number;
    district: string;
    thana: string;
    address?: string | null;
    divisionId?: number | null;
    divisionName?: string | null;
    districtId?: number | null;
    upazilaId?: number | null;
    unionId?: number | null;
    unionName?: string | null;
    postalCode?: string | null;
    weightKg?: number | null;
    status: string;
    isAvailable: boolean;
    readyForEmergency: boolean;
    totalDonations: number;
    lastDonationDate?: string | null;
    nextEligibleDate?: string | null;
  } | null;
  createdAt?: string;
  lastLoginAt?: string;
}

interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isStaffOrAdmin: boolean;
  isMember: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: { name: string; email: string; password: string; phone?: string; role?: string }) => Promise<any>;
  verifyOrganization: (challengeId: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateProfile: (data: {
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
    donor?: any;
  }) => Promise<void>;
  changePassword: (currentPass: string, newPass: string) => Promise<void>;
  initiateEmailChange: (newEmail: string) => Promise<{
    success: boolean;
    challengeId: string;
    maskedEmail: string;
    expiresInSeconds: number;
    delivered: boolean;
    provider: string;
    providerConfigured: boolean;
    message: string;
  }>;
  verifyEmailChange: (challengeId: string, code: string) => Promise<string>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchCurrentUser = async () => {
    try {
      const profile = await api.getCurrentUser();
      if (profile && profile.id) {
        setUser(profile);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCurrentUser();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.login({ email, password });
    if (res && res.user) {
      setUser(res.user);
      // Fetch full profile with linked donor details
      await fetchCurrentUser();
    }
  };

  const register = async (data: { name: string; email: string; password: string; phone?: string; role?: string }) => {
    const res = await api.register(data);
    if (res && res.user) {
      setUser(res.user);
      await fetchCurrentUser();
    }
    return res;
  };

  const verifyOrganization = async (challengeId: string, code: string) => {
    const res = await api.verifyOrganizationLogin({ challengeId, code });
    if (res && res.user) {
      setUser(res.user);
      await fetchCurrentUser();
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
  };

  const updateProfile = async (data: {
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
    donor?: any;
  }) => {
    const updated = await api.updateProfile(data);
    if (updated) {
      if (updated.id) {
        setUser(updated);
      }
      await fetchCurrentUser();
    }
  };

  const changePassword = async (currentPass: string, newPass: string) => {
    await api.changePassword(currentPass, newPass);
  };

  const initiateEmailChange = async (newEmail: string) => {
    return await api.initiateEmailChange(newEmail);
  };

  const verifyEmailChange = async (challengeId: string, code: string) => {
    const res = await api.verifyEmailChange({ challengeId, code });
    await fetchCurrentUser();
    return res.message;
  };

  const isStaffOrAdmin = Boolean(
    user && ['SUPER_ADMIN', 'ADMIN', 'STAFF', 'HOSPITAL_COORDINATOR'].includes(user.role?.toUpperCase())
  );

  const isMember = Boolean(user && !isStaffOrAdmin);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        isStaffOrAdmin,
        isMember,
        login,
        register,
        verifyOrganization,
        logout,
        refreshUser: fetchCurrentUser,
        updateProfile,
        changePassword,
        initiateEmailChange,
        verifyEmailChange,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
