import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { BdDivision, BdDistrict, BdUpazila, BdUnion } from '../types/api';
import fallbackGeo from '../data/bangladeshLocations.json';

const unionCache = new Map<number, BdUnion[]>();

export function useBangladeshLocations() {
  const [divisions, setDivisions] = useState<BdDivision[]>(() =>
    [...(fallbackGeo.divisions as BdDivision[])].sort((a, b) => a.name.localeCompare(b.name))
  );
  const [districts, setDistricts] = useState<BdDistrict[]>(() =>
    [...(fallbackGeo.districts as BdDistrict[])].sort((a, b) => a.name.localeCompare(b.name))
  );
  const [upazilas, setUpazilas] = useState<BdUpazila[]>(() =>
    [...(fallbackGeo.upazilas as BdUpazila[])].sort((a, b) => a.name.localeCompare(b.name))
  );

  useEffect(() => {
    let active = true;
    Promise.all([api.getDivisions(), api.getDistricts(), api.getUpazilas()])
      .then(([divs, dists, upzs]) => {
        if (!active) return;
        if (Array.isArray(divs) && divs.length > 0) setDivisions(divs);
        if (Array.isArray(dists) && dists.length > 0) setDistricts(dists);
        if (Array.isArray(upzs) && upzs.length > 0) setUpazilas(upzs);
      })
      .catch(() => {
        // Fallback dataset already populated with identical stable IDs
      });
    return () => {
      active = false;
    };
  }, []);

  const loadUnions = useCallback(async (upazilaId: number): Promise<BdUnion[]> => {
    if (unionCache.has(upazilaId)) {
      return unionCache.get(upazilaId)!;
    }
    try {
      const list = await api.getUnions(upazilaId);
      unionCache.set(upazilaId, list);
      return list;
    } catch {
      return [];
    }
  }, []);

  return { divisions, districts, upazilas, loadUnions };
}
