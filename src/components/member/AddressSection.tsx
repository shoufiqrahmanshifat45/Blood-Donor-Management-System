import React, { useEffect, useMemo, useState } from 'react';
import { MapPin, Info } from 'lucide-react';
import { BdDivision, BdDistrict, BdUpazila, BdUnion, MemberAddress } from '../../types/api';
import { SearchableSelect, SelectOption } from '../common/SearchableSelect';

interface AddressSectionProps {
  title: string;
  subtitle?: string;
  address: MemberAddress;
  divisions: BdDivision[];
  districts: BdDistrict[];
  upazilas: BdUpazila[];
  loadUnions: (upazilaId: number) => Promise<BdUnion[]>;
  disabled?: boolean;
  onChange: (updated: MemberAddress) => void;
  headerExtra?: React.ReactNode;
}

const AREA_BADGE_MAP: Record<string, string> = {
  UPAZILA: 'Upazila',
  METRO_THANA: 'Metro Thana',
  CITY_CORPORATION: 'City Corp',
};

export const AddressSection: React.FC<AddressSectionProps> = ({
  title,
  subtitle,
  address,
  divisions,
  districts,
  upazilas,
  loadUnions,
  disabled = false,
  onChange,
  headerExtra,
}) => {
  const [unions, setUnions] = useState<BdUnion[]>([]);
  const [loadingUnions, setLoadingUnions] = useState(false);

  // Filtered Districts for selected Division
  const districtOptions = useMemo<SelectOption[]>(() => {
    const filtered = address.divisionId
      ? districts.filter((d) => d.divisionId === address.divisionId)
      : districts;
    return filtered.map((d) => ({
      value: d.id,
      label: d.name,
      secondaryLabel: d.bnName,
    }));
  }, [districts, address.divisionId]);

  // Filtered Upazilas / Metro Thanas for selected District
  const upazilaOptions = useMemo<SelectOption[]>(() => {
    if (!address.districtId) return [];
    return upazilas
      .filter((u) => u.districtId === address.districtId)
      .map((u) => ({
        value: u.id,
        label: u.name,
        secondaryLabel: u.bnName !== u.name ? u.bnName : undefined,
        badge: AREA_BADGE_MAP[u.areaType] || 'Upazila',
      }));
  }, [upazilas, address.districtId]);

  const divisionOptions = useMemo<SelectOption[]>(
    () =>
      divisions.map((div) => ({
        value: div.id,
        label: div.name,
        secondaryLabel: div.bnName,
      })),
    [divisions]
  );

  // Load unions dynamically whenever Upazila changes
  useEffect(() => {
    let active = true;
    if (!address.upazilaId) {
      setUnions([]);
      return;
    }
    setLoadingUnions(true);
    loadUnions(address.upazilaId)
      .then((list) => {
        if (active) setUnions(list);
      })
      .finally(() => {
        if (active) setLoadingUnions(false);
      });
    return () => {
      active = false;
    };
  }, [address.upazilaId, loadUnions]);

  const unionOptions = useMemo<SelectOption[]>(
    () =>
      unions.map((u) => ({
        value: u.id,
        label: u.name,
        secondaryLabel: u.bnName,
      })),
    [unions]
  );

  const handleDivisionChange = (val: string | number | null) => {
    const divId = val ? Number(val) : null;
    const divObj = divId ? divisions.find((d) => d.id === divId) : undefined;
    // Clear invalid child selections on parent change
    onChange({
      ...address,
      divisionId: divId,
      divisionName: divObj?.name || null,
      districtId: null,
      districtName: null,
      upazilaId: null,
      upazilaName: null,
      unionId: null,
      unionName: null,
    });
  };

  const handleDistrictChange = (val: string | number | null) => {
    const distId = val ? Number(val) : null;
    const distObj = distId ? districts.find((d) => d.id === distId) : undefined;
    const parentDiv = distObj ? divisions.find((dv) => dv.id === distObj.divisionId) : undefined;
    onChange({
      ...address,
      divisionId: parentDiv?.id ?? address.divisionId ?? null,
      divisionName: parentDiv?.name ?? address.divisionName ?? null,
      districtId: distId,
      districtName: distObj?.name || null,
      upazilaId: null,
      upazilaName: null,
      unionId: null,
      unionName: null,
    });
  };

  const handleUpazilaChange = (val: string | number | null) => {
    const upzId = val ? Number(val) : null;
    const upzObj = upzId ? upazilas.find((u) => u.id === upzId) : undefined;
    onChange({
      ...address,
      upazilaId: upzId,
      upazilaName: upzObj?.name || null,
      unionId: null,
      unionName: null,
    });
  };

  const handleUnionChange = (val: string | number | null) => {
    const unId = val ? Number(val) : null;
    const unObj = unId ? unions.find((u) => u.id === unId) : undefined;
    onChange({
      ...address,
      unionId: unId,
      unionName: unObj?.name || null,
    });
  };

  return (
    <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-900 dark:text-white text-base flex items-center gap-2">
            <MapPin className="w-4 h-4 text-red-500" /> {title}
          </h3>
          {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {headerExtra}
      </div>

      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${disabled ? 'opacity-75' : ''}`}>
        <SearchableSelect
          label="Division (বিভাগ)"
          value={address.divisionId}
          options={divisionOptions}
          placeholder="Select Division"
          disabled={disabled}
          onChange={handleDivisionChange}
        />

        <SearchableSelect
          label="District (জেলা)"
          value={address.districtId}
          options={districtOptions}
          placeholder={address.divisionId ? 'Select District' : 'Select Division first (or search all 64)'}
          disabled={disabled}
          onChange={handleDistrictChange}
        />

        <SearchableSelect
          label="Upazila / Thana (উপজেলা / থানা)"
          value={address.upazilaId}
          options={upazilaOptions}
          placeholder={address.districtId ? 'Select Upazila or Thana' : 'Select District first'}
          disabled={disabled || !address.districtId}
          onChange={handleUpazilaChange}
        />

        {/* Union / Ward: Dropdown when official unions exist, otherwise clear free-text Area / Ward field */}
        {address.upazilaId && (loadingUnions || unions.length > 0) ? (
          <SearchableSelect
            label="Union / Ward (ইউনিয়ন / ওয়ার্ড)"
            value={address.unionId}
            options={unionOptions}
            placeholder={loadingUnions ? 'Loading unions...' : 'Select Union'}
            disabled={disabled || loadingUnions}
            onChange={handleUnionChange}
          />
        ) : (
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
              Union / Ward / Pourashava
            </label>
            <input
              type="text"
              disabled={disabled}
              placeholder={
                address.upazilaId
                  ? 'e.g. Ward 15 or Municipal Ward'
                  : 'Select Upazila/Thana or enter Ward/Union'
              }
              value={address.unionName || ''}
              onChange={(e) => onChange({ ...address, unionId: null, unionName: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-900/60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-red-500/30"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
            Village / Area / Mohalla
          </label>
          <input
            type="text"
            disabled={disabled}
            placeholder="e.g. Kalabagan, West Shawrapara, Village Name"
            value={address.villageArea || ''}
            onChange={(e) => onChange({ ...address, villageArea: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-900/60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-red-500/30"
          />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
            House / Road / Holding No.
          </label>
          <input
            type="text"
            disabled={disabled}
            placeholder="e.g. House 14, Road 5, Block C"
            value={address.houseRoad || ''}
            onChange={(e) => onChange({ ...address, houseRoad: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-900/60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-red-500/30"
          />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
            Postal Code
          </label>
          <input
            type="text"
            maxLength={4}
            disabled={disabled}
            placeholder="e.g. 1205"
            value={address.postalCode || ''}
            onChange={(e) => onChange({ ...address, postalCode: e.target.value.replace(/[^0-9]/g, '') })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-900/60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-red-500/30"
          />
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
            Additional Address Details
          </label>
          <input
            type="text"
            disabled={disabled}
            placeholder="Landmark, flat/floor, nearby hospital or school"
            value={address.details || ''}
            onChange={(e) => onChange({ ...address, details: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-900/60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-red-500/30"
          />
        </div>
      </div>

      {address.upazilaId && !loadingUnions && unions.length === 0 && (
        <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          Union-level records are not applicable or unavailable for this metropolitan/newly formed area—enter your Ward or Village/Area manually above.
        </p>
      )}
    </div>
  );
};
