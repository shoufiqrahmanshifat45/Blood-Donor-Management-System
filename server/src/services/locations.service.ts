import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import { ensureLocationsSeeded, getBangladeshLocationDataset } from '../db/seedLocations.js';
import { BadRequestError } from '../utils/errors.js';

export interface AddressInput {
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

export interface ResolvedAddress {
  divisionId: number | null;
  divisionName: string | null;
  districtId: number | null;
  districtName: string | null;
  upazilaId: number | null;
  upazilaName: string | null;
  unionId: number | null;
  unionName: string | null;
  villageArea: string | null;
  houseRoad: string | null;
  postalCode: string | null;
  details: string | null;
}

export class LocationsService {
  async getSummary() {
    const dataset = getBangladeshLocationDataset();
    const officialUpazilas = dataset.upazilas.filter((u) => u.areaType === 'UPAZILA').length;
    const cityCorporations = dataset.upazilas.filter((u) => u.areaType === 'CITY_CORPORATION').length;
    const metroThanas = dataset.upazilas.filter((u) => u.areaType === 'METRO_THANA').length;

    return {
      source: dataset.source,
      counts: {
        divisions: dataset.divisions.length,
        districts: dataset.districts.length,
        upazilas: officialUpazilas,
        cityCorporations,
        metroThanas,
        totalAreaNodes: dataset.upazilas.length,
        unions: dataset.unions.length,
        postcodes: dataset.postcodes.length,
      },
    };
  }

  async getDivisions() {
    const isDb = await checkDatabaseConnection();
    if (isDb) {
      await ensureLocationsSeeded();
      return prisma.bdDivision.findMany({ orderBy: { name: 'asc' } });
    }
    return [...getBangladeshLocationDataset().divisions].sort((a, b) => a.name.localeCompare(b.name));
  }

  async getDistricts(divisionId?: number) {
    const isDb = await checkDatabaseConnection();
    if (isDb) {
      await ensureLocationsSeeded();
      return prisma.bdDistrict.findMany({
        where: divisionId ? { divisionId } : undefined,
        orderBy: { name: 'asc' },
      });
    }
    const list = getBangladeshLocationDataset().districts;
    return (divisionId ? list.filter((d) => d.divisionId === divisionId) : list).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  async getUpazilas(districtId?: number) {
    const isDb = await checkDatabaseConnection();
    if (isDb) {
      await ensureLocationsSeeded();
      return prisma.bdUpazila.findMany({
        where: districtId ? { districtId } : undefined,
        orderBy: [{ areaType: 'desc' }, { name: 'asc' }],
      });
    }
    const list = getBangladeshLocationDataset().upazilas;
    return (districtId ? list.filter((u) => u.districtId === districtId) : list).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  async getUnions(upazilaId: number) {
    const isDb = await checkDatabaseConnection();
    if (isDb) {
      await ensureLocationsSeeded();
      return prisma.bdUnion.findMany({
        where: { upazilaId },
        orderBy: { name: 'asc' },
      });
    }
    return getBangladeshLocationDataset()
      .unions.filter((u) => u.upazilaId === upazilaId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getPostcodes(districtId?: number, upazilaId?: number) {
    const list = getBangladeshLocationDataset().postcodes;
    return list.filter((p) => {
      if (districtId && p.districtId !== districtId) return false;
      if (upazilaId && p.upazilaId !== upazilaId) return false;
      return true;
    });
  }

  /**
   * Validates Division -> District -> Upazila -> Union hierarchy against the
   * authoritative Bangladesh location dataset and normalizes stored names + stable IDs.
   */
  async resolveAndValidateAddress(input: AddressInput, label: string): Promise<ResolvedAddress> {
    const dataset = getBangladeshLocationDataset();

    let divisionId = input.divisionId ?? null;
    let districtId = input.districtId ?? null;
    let upazilaId = input.upazilaId ?? null;
    let unionId = input.unionId ?? null;

    let division = divisionId ? dataset.divisions.find((d) => d.id === divisionId) : undefined;
    if (divisionId && !division) {
      throw new BadRequestError(`${label}: Invalid division selection.`);
    }

    let district = districtId ? dataset.districts.find((d) => d.id === districtId) : undefined;
    if (districtId && !district) {
      throw new BadRequestError(`${label}: Invalid district selection.`);
    }

    if (district) {
      if (division && district.divisionId !== division.id) {
        throw new BadRequestError(
          `${label}: District "${district.name}" does not belong to Division "${division.name}".`
        );
      }
      if (!division) {
        division = dataset.divisions.find((d) => d.id === district!.divisionId);
        divisionId = division?.id ?? null;
      }
    }

    let upazila = upazilaId ? dataset.upazilas.find((u) => u.id === upazilaId) : undefined;
    if (upazilaId && !upazila) {
      throw new BadRequestError(`${label}: Invalid upazila or thana selection.`);
    }

    if (upazila) {
      if (district && upazila.districtId !== district.id) {
        throw new BadRequestError(
          `${label}: "${upazila.name}" does not belong to District "${district.name}".`
        );
      }
      if (!district) {
        district = dataset.districts.find((d) => d.id === upazila!.districtId);
        districtId = district?.id ?? null;
        if (district && !division) {
          division = dataset.divisions.find((d) => d.id === district!.divisionId);
          divisionId = division?.id ?? null;
        }
      }
    }

    let union = unionId ? dataset.unions.find((un) => un.id === unionId) : undefined;
    if (unionId && !union) {
      throw new BadRequestError(`${label}: Invalid union selection.`);
    }

    if (union) {
      if (upazila && union.upazilaId !== upazila.id) {
        throw new BadRequestError(
          `${label}: Union "${union.name}" does not belong to "${upazila.name}".`
        );
      }
      if (!upazila) {
        upazila = dataset.upazilas.find((u) => u.id === union!.upazilaId);
        upazilaId = upazila?.id ?? null;
        if (upazila && !district) {
          district = dataset.districts.find((d) => d.id === upazila!.districtId);
          districtId = district?.id ?? null;
        }
        if (district && !division) {
          division = dataset.divisions.find((d) => d.id === district!.divisionId);
          divisionId = division?.id ?? null;
        }
      }
    }

    // Ensure FK rows exist in PostgreSQL whenever an administrative ID is stored
    if (divisionId || districtId || upazilaId || unionId) {
      await ensureLocationsSeeded();
    }

    return {
      divisionId,
      divisionName: division ? division.name : input.divisionName?.trim() || null,
      districtId,
      districtName: district ? district.name : input.districtName?.trim() || null,
      upazilaId,
      upazilaName: upazila ? upazila.name : input.upazilaName?.trim() || null,
      unionId,
      unionName: union ? union.name : input.unionName?.trim() || null,
      villageArea: input.villageArea?.trim() || null,
      houseRoad: input.houseRoad?.trim() || null,
      postalCode: input.postalCode?.trim() || null,
      details: input.details?.trim() || null,
    };
  }
}

export const locationsService = new LocationsService();
