import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Plus,
  CheckCircle2,
  Clock,
  XCircle,
  Droplets,
  MapPin,
  Edit3,
  Eye,
  X,
  RefreshCw,
} from 'lucide-react';
import { api } from '../services/api';
import { DonationItem, DonationStatus, BloodGroup, BloodRequestItem } from '../types/api';
import { DetailedDonor } from '../data/mockData';
import { getBloodGroupColor } from '../utils/bloodGroupColors';
import { useNotification } from '../context/NotificationContext';

interface DonationsViewProps {
  searchQuery?: string;
  onDataChange?: () => void;
}

export const DonationsView: React.FC<DonationsViewProps> = ({ searchQuery = '', onDataChange }) => {
  const { success, error } = useNotification();
  const [donations, setDonations] = useState<DonationItem[]>([]);
  const [donors, setDonors] = useState<DetailedDonor[]>([]);
  const [requests, setRequests] = useState<BloodRequestItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [filterGroup, setFilterGroup] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | DonationStatus>('ALL');

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedDonation, setSelectedDonation] = useState<DonationItem | null>(null);
  const [editingDonation, setEditingDonation] = useState<DonationItem | null>(null);

  // Form state
  const [selectedDonorId, setSelectedDonorId] = useState('');
  const [bloodGroup, setBloodGroup] = useState<BloodGroup>('O+');
  const [units, setUnits] = useState(1);
  const [location, setLocation] = useState('Dhaka Central Blood Bank');
  const [donationDate, setDonationDate] = useState(new Date().toISOString().split('T')[0]);
  const [bloodRequestId, setBloodRequestId] = useState('');
  const [status, setStatus] = useState<DonationStatus>('Completed');
  const [notes, setNotes] = useState('');

  // Edit state
  const [editStatus, setEditStatus] = useState<DonationStatus>('Completed');
  const [editLocation, setEditLocation] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [donationList, donorRes, reqRes] = await Promise.all([
        api.getDonations({
          bloodGroup: filterGroup !== 'ALL' ? filterGroup : undefined,
          status: filterStatus !== 'ALL' ? filterStatus : undefined,
          search: (localSearch || searchQuery).trim() || undefined,
          limit: 50,
        }),
        api.searchDonors({ limit: 100 }),
        api.getBloodRequests({ limit: 50 }),
      ]);
      setDonations(donationList);
      setDonors(donorRes.donors);
      setRequests(reqRes.requests.filter((r) => r.urgency === 'Urgent' || r.urgency === 'Pending'));
    } catch (err: any) {
      error('Load Failed', err?.message || 'Unable to load donation records.');
    } finally {
      setLoading(false);
    }
  }, [filterGroup, filterStatus, localSearch, searchQuery, error]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  const handleSelectDonor = (donorId: string) => {
    setSelectedDonorId(donorId);
    const match = donors.find((d) => d.id === donorId);
    if (match) {
      setBloodGroup(match.bloodGroup);
    }
  };

  const handleCreateDonation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDonorId) {
      error('Missing Donor', 'Please select a verified donor.');
      return;
    }

    setIsSubmitting(true);
    try {
      await api.recordDonation({
        donorId: selectedDonorId,
        bloodRequestId: bloodRequestId || undefined,
        bloodGroup,
        units,
        status,
        location: location.trim(),
        donationDate,
        notes: notes.trim() || undefined,
      });
      success(
        'Donation Recorded',
        status === 'Completed'
          ? 'Verified blood donation saved and blood inventory updated.'
          : 'Donation entry saved as Pending (inventory not updated until completed).'
      );
      setIsAddOpen(false);
      setNotes('');
      setBloodRequestId('');
      await loadData();
      onDataChange?.();
    } catch (err: any) {
      error('Cannot Record Donation', err?.message || 'Failed to record donation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditModal = (donation: DonationItem) => {
    setEditingDonation(donation);
    setEditStatus(donation.status || 'Completed');
    setEditLocation(donation.location);
    setEditNotes(donation.notes || '');
  };

  const handleUpdateDonation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDonation) return;
    setIsSubmitting(true);
    try {
      await api.updateDonation(editingDonation.id, {
        status: editStatus,
        location: editLocation.trim(),
        notes: editNotes.trim() || null,
      });
      success('Donation Updated', 'Donation record and stock balances updated accurately.');
      setEditingDonation(null);
      await loadData();
      onDataChange?.();
    } catch (err: any) {
      error('Update Failed', err?.message || 'Failed to update donation record.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (s?: DonationStatus) => {
    switch (s) {
      case 'Pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
            <Clock className="w-3 h-3" /> Pending
          </span>
        );
      case 'Cancelled':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
            <XCircle className="w-3 h-3" /> Cancelled
          </span>
        );
      case 'Completed':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
            <CheckCircle2 className="w-3 h-3" /> Completed
          </span>
        );
    }
  };

  const totalCompletedUnits = donations
    .filter((d) => (d.status || 'Completed') === 'Completed')
    .reduce((sum, d) => sum + d.units, 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0f172a] dark:text-white">Donation Management</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Record, verify, and audit completed blood donations. Only completed donations increment donor counts and blood stock.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-[#0c1527] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => setIsAddOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#ef4444] hover:bg-[#dc2626] text-white text-xs font-semibold rounded-xl shadow-sm transition-all"
          >
            <Plus className="w-4 h-4" />
            Record Donation
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-[#0c1527] p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-xs grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Search by donor name, phone, or donation center..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/20"
          />
        </div>
        <select
          value={filterGroup}
          onChange={(e) => setFilterGroup(e.target.value)}
          className="px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">All Blood Groups</option>
          {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
            <option key={bg} value={bg}>
              {bg}
            </option>
          ))}
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as any)}
          className="px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">All Statuses</option>
          <option value="Completed">Completed</option>
          <option value="Pending">Pending</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>

      {/* Summary Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
        <span>
          Showing <strong className="text-slate-800 dark:text-white">{donations.length}</strong> donation record(s)
        </span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
          <Droplets className="w-3.5 h-3.5" />
          Verified Units Shown: {totalCompletedUnits} unit(s)
        </span>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#0c1527] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider bg-slate-50/70 dark:bg-[#131d33]/60">
                <th className="py-3 px-4">Donor</th>
                <th className="py-3 px-4">Blood Group</th>
                <th className="py-3 px-4">Units</th>
                <th className="py-3 px-4">Date & Center</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Verified By</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Loading donation records...
                  </td>
                </tr>
              ) : donations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    No blood donation records match your current filters.
                  </td>
                </tr>
              ) : (
                donations.map((d) => {
                  const colorDef = getBloodGroupColor(d.bloodGroup);
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-800 dark:text-white">
                        <div>{d.donor?.name || d.donorName || 'Verified Donor'}</div>
                        <div className="text-[11px] font-normal text-slate-400">{d.donor?.phone || ''}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          style={{ backgroundColor: colorDef.hex }}
                          className="px-2.5 py-1 rounded-md text-[11px] font-bold text-white inline-block"
                        >
                          {d.bloodGroup}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-100">
                        {d.units} unit{d.units > 1 ? 's' : ''}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-700 dark:text-slate-200 font-medium">
                          {new Date(d.donationDate).toLocaleDateString()}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-400 mt-0.5">
                          <MapPin className="w-3 h-3" /> {d.location}
                        </div>
                      </td>
                      <td className="py-3 px-4">{getStatusBadge(d.status)}</td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                        {d.verifiedBy?.name || 'System Staff'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => setSelectedDonation(d)}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                            title="View Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => openEditModal(d)}
                            className="p-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 text-blue-600 dark:text-blue-400"
                            title="Edit / Update Status"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Donation Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 rounded-2xl shadow-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-base text-[#0f172a] dark:text-white">Record Blood Donation</h3>
              <button onClick={() => setIsAddOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleCreateDonation} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Donor *</label>
                <select
                  required
                  value={selectedDonorId}
                  onChange={(e) => handleSelectDonor(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                >
                  <option value="">Select a registered donor...</option>
                  {donors.map((dn) => (
                    <option key={dn.id} value={dn.id}>
                      {dn.name} ({dn.bloodGroup}) — {dn.phone} [{dn.district}]
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Blood Group</label>
                  <select
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value as BloodGroup)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                  >
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Units</label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={units}
                    onChange={(e) => setUnits(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as DonationStatus)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                  >
                    <option value="Completed">Completed</option>
                    <option value="Pending">Pending</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Donation Date *</label>
                  <input
                    type="date"
                    required
                    value={donationDate}
                    onChange={(e) => setDonationDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Link Request (Optional)</label>
                  <select
                    value={bloodRequestId}
                    onChange={(e) => setBloodRequestId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                  >
                    <option value="">General Inventory Stock</option>
                    {requests.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.patientName} ({r.bloodGroup}) - {r.hospital}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Hospital / Collection Center *</label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Clinical Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-[#ef4444] hover:bg-[#dc2626] text-white font-semibold disabled:opacity-60"
                >
                  {isSubmitting ? 'Saving...' : 'Save Donation Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {selectedDonation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 rounded-2xl shadow-xl w-full max-w-md p-6 text-xs space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-base text-[#0f172a] dark:text-white">Donation Details</h3>
              <button onClick={() => setSelectedDonation(null)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-slate-400">Donor</p>
                <p className="font-bold text-slate-800 dark:text-white">{selectedDonation.donor?.name || selectedDonation.donorName}</p>
              </div>
              <div>
                <p className="text-slate-400">Blood Group & Units</p>
                <p className="font-bold text-slate-800 dark:text-white">
                  {selectedDonation.bloodGroup} · {selectedDonation.units} unit(s)
                </p>
              </div>
              <div>
                <p className="text-slate-400">Date</p>
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  {new Date(selectedDonation.donationDate).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Status</p>
                <div className="mt-0.5">{getStatusBadge(selectedDonation.status)}</div>
              </div>
              <div className="col-span-2">
                <p className="text-slate-400">Location</p>
                <p className="font-semibold text-slate-700 dark:text-slate-200">{selectedDonation.location}</p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-400">Verified By</p>
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  {selectedDonation.verifiedBy?.name || 'Authorized Staff'}
                </p>
              </div>
              {selectedDonation.notes && (
                <div className="col-span-2">
                  <p className="text-slate-400">Notes</p>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">{selectedDonation.notes}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingDonation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-100 dark:border-slate-800 rounded-2xl shadow-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-base text-[#0f172a] dark:text-white">Update Donation Record</h3>
              <button onClick={() => setEditingDonation(null)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleUpdateDonation} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as DonationStatus)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                >
                  <option value="Completed">Completed</option>
                  <option value="Pending">Pending</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Location</label>
                <input
                  type="text"
                  required
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingDonation(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-60"
                >
                  {isSubmitting ? 'Updating...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
