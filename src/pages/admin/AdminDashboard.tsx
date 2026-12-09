import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Calendar as CalendarIcon, RefreshCw } from 'lucide-react';
import { Sidebar } from '../../components/layout/Sidebar';
import { Navbar } from '../../components/layout/Navbar';
import { StatCards } from '../../components/dashboard/StatCards';
import { DonorsByBloodGroupChart } from '../../components/dashboard/DonorsByBloodGroupChart';
import { GenderDistributionChart } from '../../components/dashboard/GenderDistributionChart';
import { RecentBloodRequests } from '../../components/dashboard/RecentBloodRequests';
import { BloodStockTable } from '../../components/dashboard/BloodStockTable';
import { DonorTrendChart } from '../../components/dashboard/DonorTrendChart';
import { QuickActions } from '../../components/dashboard/QuickActions';
import { BloodGroupSearch } from '../../components/dashboard/BloodGroupSearch';
import { ActionModals } from '../../components/modals/ActionModals';
import { useNotification } from '../../context/NotificationContext';
import { useDashboardData } from '../../hooks/useDashboardData';
import {
  StatCardSkeleton,
  ChartSkeleton,
  TableSkeleton,
  ListSkeleton,
} from '../../components/common/LoadingSkeleton';
import { ErrorBanner } from '../../components/common/ErrorState';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

// Full Page Views
import { DonorsView } from '../DonorsView';
import { DonationsView } from '../DonationsView';
import { BloodStockView } from '../BloodStockView';
import { FindDonorsView } from '../FindDonorsView';
import { BloodRequestsView } from '../BloodRequestsView';
import { AppointmentsView } from '../AppointmentsView';
import { ReportsView } from '../ReportsView';
import { ToolsView } from '../ToolsView';
import { SettingsView } from '../SettingsView';
import { AuthModal } from '../../components/modals/AuthModal';
import { DonorRegistrationModal } from '../DonorRegistrationModal';

const TAB_TO_PATH: Record<string, string> = {
  dashboard: '/management',
  donors: '/management/donors',
  donations: '/management/donations',
  'blood-requests': '/management/requests',
  'blood-stock': '/management/blood-stock',
  appointments: '/management/appointments',
  reports: '/management/reports',
  settings: '/management/settings',
  'search-blood-group': '/management/search-blood-group',
  'bmi-calculator': '/management/bmi-calculator',
  eligibility: '/management/eligibility',
  'emergency-contacts': '/management/emergency-contacts',
  tools: '/management/tools',
};

export const AdminDashboard: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();

  // Map subpaths from URL to tabs cleanly
  const getInitialTab = () => {
    const path = location.pathname.replace(/^\/management\/?/, '').replace(/\/+$/, '');
    if (path === 'donors') return 'donors';
    if (path === 'donations') return 'donations';
    if (path === 'requests' || path === 'blood-requests') return 'blood-requests';
    if (path === 'blood-stock') return 'blood-stock';
    if (path === 'appointments') return 'appointments';
    if (path === 'reports') return 'reports';
    if (path === 'settings') return 'settings';
    if (path === 'search-blood-group') return 'search-blood-group';
    if (path === 'bmi-calculator') return 'bmi-calculator';
    if (path === 'eligibility') return 'eligibility';
    if (path === 'emergency-contacts') return 'emergency-contacts';
    if (path === 'tools') return 'tools';
    return 'dashboard';
  };

  const [currentTab, setCurrentTab] = useState(getInitialTab());
  const navigateToTab = (tab: string) => {
    setCurrentTab(tab);
    const targetPath = TAB_TO_PATH[tab] || '/management';
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
  };
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [isRegisterDonorOpen, setIsRegisterDonorOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchBloodParams, setSearchBloodParams] = useState<{
    bloodGroup: string;
    district: string;
    thana: string;
  }>({ bloodGroup: 'O+', district: 'Dhaka', thana: '' });

  const { data, loading, error, refresh } = useDashboardData();
  const { info, success } = useNotification();

  useEffect(() => {
    setCurrentTab(getInitialTab());
  }, [location.pathname]);

  const handleQuickAction = (actionId: string) => {
    if (actionId === 'add-donor') {
      setIsRegisterDonorOpen(true);
    } else if (actionId === 'book-appointment') {
      navigateToTab('appointments');
    } else if (actionId === 'view-reports') {
      navigateToTab('reports');
    } else if (actionId === 'search-blood-group') {
      navigateToTab('search-blood-group');
    } else if (actionId === 'bmi-calculator') {
      navigateToTab('bmi-calculator');
    } else if (actionId === 'register-request') {
      setActiveModal('register-request');
    } else {
      setActiveModal(actionId);
    }
  };

  const handleSearchBlood = async (bloodGroup: string, district: string, thana: string) => {
    setIsSearching(true);
    setSearchBloodParams({ bloodGroup, district, thana });
    try {
      const result = await api.searchDonors({ bloodGroup, district, thana });
      const queryParts = [bloodGroup, district, thana].filter(Boolean).join(' • ');
      if (result.donors.length > 0) {
        success(
          'Donors Located',
          `Found ${result.donors.length} matching donors for ${queryParts || 'all areas'}. Navigating to directory...`
        );
      } else {
        info(
          'Search Completed',
          queryParts
            ? `No exact matches for ${queryParts}. Broadcast request recommended.`
            : 'Please specify criteria to filter donors.'
        );
      }
      navigateToTab('search-blood-group');
    } finally {
      setIsSearching(false);
    }
  };

  const handleStatCardClick = (metricId: string) => {
    switch (metricId) {
      case 'total-donors':
        navigateToTab('donors');
        break;
      case 'total-donations':
        navigateToTab('donations');
        break;
      case 'blood-requests':
        navigateToTab('blood-requests');
        break;
      case 'available-units':
        navigateToTab('blood-stock');
        break;
      default:
        break;
    }
  };

  // Derived statistics and chart data strictly from PostgreSQL
  const statMetrics = data?.stats
    ? data.stats.map((s, idx) => ({
        id: s.id,
        label: s.title,
        value: String(s.value),
        trend: s.change,
        trendType: (s.isPositive ? 'up' : 'down') as 'up' | 'down',
        trendContext: s.comparisonText,
        icon: (['users', 'droplet', 'file-text', 'shield-check'][idx] || 'users') as any,
        iconBg: '',
      }))
    : [];

  const bloodGroupChartData = data?.donorsByBloodGroup
    ? data.donorsByBloodGroup.map((d) => ({ bloodGroup: d.group, count: d.count }))
    : [];

  const genderData = data?.genderDistribution
    ? data.genderDistribution.map((g) => ({
        name: g.gender,
        percentage: g.percentage,
        count: g.count,
        color: g.color,
      }))
    : [];

  const stockData = data?.bloodStock
    ? data.bloodStock.map((s) => ({
        bloodGroup: s.bloodGroup,
        units: s.availableUnits,
        status: (s.status === 'Critical' ? 'Low' : s.status) as 'Good' | 'Low',
      }))
    : [];

  const trendData = data?.donorRegistrationTrends || [];

  const recentRequestsData = data?.recentBloodRequests
    ? data.recentBloodRequests.map((r) => ({
        id: r.id,
        donorName: r.patientName,
        bloodGroup: r.bloodGroup,
        bloodGroupColor: (['A+', 'B+', 'O+', 'AB+'].includes(r.bloodGroup) ? 'red' : 'blue') as 'red' | 'blue',
        hospital: r.hospital,
        timeAgo: r.timeAgo,
        status: (r.urgency === 'Cancelled' ? 'Pending' : r.urgency) as 'Urgent' | 'Pending' | 'Fulfilled',
      }))
    : [];

  const renderDashboardView = () => (
    <div className="flex flex-col xl:flex-row gap-3.5 items-start">
      {/* Left Main Section */}
      <div className="flex-1 min-w-0 space-y-3 w-full">
        {/* Header Row: Dashboard Title, Subtitle, and Real-Time Clock */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 h-[44px]">
          <div>
            <h1 className="text-[23px] font-bold text-[#0f172a] dark:text-white tracking-tight leading-tight">
              Management Dashboard
            </h1>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
              Welcome back, {user?.name || 'Administrator'}! Here is your operational blood inventory and management overview.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            {/* Refresh Button */}
            <button
              onClick={refresh}
              className="p-1.5 bg-white dark:bg-[#0f172a] border border-slate-200/70 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white transition-colors shadow-[0_1px_3px_rgba(0,0,0,0.02)]"
              title="Refresh data"
              aria-label="Refresh data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && (
          <ErrorBanner
            message={`Dashboard sync notice: ${error}`}
            onRetry={refresh}
            className="mb-2 shadow-xs"
          />
        )}

        {/* Row 1: 4 Stat Cards */}
        {loading && !data ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </div>
        ) : (
          <StatCards stats={statMetrics} onCardClick={handleStatCardClick} />
        )}

        {/* Row 2: Donors by Blood Group & Gender Distribution */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {loading && !data ? (
            <>
              <ChartSkeleton />
              <ChartSkeleton />
            </>
          ) : (
            <>
              <DonorsByBloodGroupChart data={bloodGroupChartData} />
              <GenderDistributionChart
                data={genderData}
                totalDonors={data?.totalDonorsCount || '0'}
              />
            </>
          )}
        </div>

        {/* Row 3: Blood Stock Table & Donor Registration Trend */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          <div className="lg:col-span-5 h-full">
            {loading && !data ? (
              <div className="bg-white rounded-2xl p-5 border border-slate-100">
                <TableSkeleton rows={8} />
              </div>
            ) : (
              <BloodStockTable
                stock={stockData}
                onViewAll={() => navigateToTab('blood-stock')}
              />
            )}
          </div>
          <div className="lg:col-span-7 h-full">
            {loading && !data ? (
              <ChartSkeleton />
            ) : (
              <DonorTrendChart data={trendData} />
            )}
          </div>
        </div>

        {/* Row 4: Search Blood Group Section */}
        <BloodGroupSearch onSearch={handleSearchBlood} isLoading={isSearching} />
      </div>

      {/* Right Sidebar Widgets Column (~325px, aligned with 4 Stat Cards) */}
      <div className="w-full xl:w-[325px] shrink-0 space-y-3.5 flex flex-col xl:pt-[48px]">
        {/* Recent Blood Requests */}
        {loading && !data ? (
          <div className="bg-white rounded-2xl p-5 border border-slate-100">
            <ListSkeleton count={5} />
          </div>
        ) : (
          <RecentBloodRequests
            requests={recentRequestsData}
            onViewAll={() => navigateToTab('blood-requests')}
          />
        )}

        {/* Quick Actions */}
        <QuickActions onActionClick={handleQuickAction} />
      </div>
    </div>
  );

  const renderActiveView = () => {
    switch (currentTab) {
      case 'donors':
        return (
          <DonorsView
            initialSearchQuery={searchQuery}
            onRequestBlood={() => navigateToTab('blood-requests')}
            onBookAppointment={() => navigateToTab('appointments')}
            onDataChange={refresh}
          />
        );
      case 'donations':
        return <DonationsView searchQuery={searchQuery} onDataChange={refresh} />;
      case 'blood-requests':
        return <BloodRequestsView onDataChange={refresh} />;
      case 'blood-stock':
        return <BloodStockView onDataChange={refresh} />;
      case 'appointments':
        return <AppointmentsView onNavigateTab={(tab) => navigateToTab(tab)} onDataChange={refresh} />;
      case 'reports':
        return <ReportsView />;
      case 'search-blood-group':
        return (
          <FindDonorsView
            initialBloodGroup={searchBloodParams.bloodGroup}
            initialDistrict={searchBloodParams.district}
            initialThana={searchBloodParams.thana}
            onBookAppointment={() => navigateToTab('appointments')}
            onRequestBlood={() => navigateToTab('blood-requests')}
          />
        );
      case 'bmi-calculator':
        return <ToolsView defaultTab="bmi" onNavigateTab={(tab) => navigateToTab(tab)} />;
      case 'eligibility':
        return <ToolsView defaultTab="eligibility" onNavigateTab={(tab) => navigateToTab(tab)} />;
      case 'emergency-contacts':
        return <ToolsView defaultTab="emergency" onNavigateTab={(tab) => navigateToTab(tab)} />;
      case 'tools':
        return <ToolsView defaultTab="search" onNavigateTab={(tab) => navigateToTab(tab)} />;
      case 'settings':
        return <SettingsView />;
      case 'dashboard':
      default:
        return renderDashboardView();
    }
  };

  return (
    <div className="min-h-screen bg-[#f3f6fa] dark:bg-[#070d19] flex flex-row font-sans text-slate-800 dark:text-slate-100 antialiased selection:bg-red-500 selection:text-white transition-colors">
      {/* Sidebar Navigation (240px wide on desktop) */}
      <div
        className={`fixed inset-y-0 left-0 z-40 transform lg:relative lg:translate-x-0 transition-transform duration-200 ease-in-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Sidebar
          currentTab={currentTab}
          onTabChange={(tab) => {
            navigateToTab(tab);
            setSidebarOpen(false);
          }}
        />
      </div>

      {/* Backdrop for mobile sidebar */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-30 lg:hidden"
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Navbar
          onMenuToggle={() => setSidebarOpen(!sidebarOpen)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSearchSubmit={() => {
            if (searchQuery.trim()) {
              navigateToTab('donors');
            }
          }}
          onProfileClick={() => setIsAuthModalOpen(true)}
          onNavigateTab={(tab) => navigateToTab(tab)}
        />

        {/* Page Container */}
        <main className="flex-1 px-5 py-3.5 space-y-3 max-w-[1536px] w-full">
          {error && (
            <ErrorBanner
              message={`Backend API error: ${error}`}
              onRetry={refresh}
            />
          )}

          {renderActiveView()}
        </main>
      </div>

      {/* Interactive Action Modals (for quick actions) */}
      <ActionModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        onSuccess={refresh}
      />

      {/* Dedicated Donor Registration Modal */}
      <DonorRegistrationModal
        isOpen={isRegisterDonorOpen}
        onClose={() => setIsRegisterDonorOpen(false)}
        onSuccess={() => {
          setIsRegisterDonorOpen(false);
          refresh();
        }}
      />

      {/* User Account / Profile / Auth Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        initialMode="profile"
      />
    </div>
  );
};
