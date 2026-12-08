import fs from 'fs';
import path from 'path';
import { prisma } from './prisma.js';

export interface BdDivisionRecord {
  id: number;
  name: string;
  bnName: string;
  bbsCode: string | null;
  url: string | null;
}

export interface BdDistrictRecord {
  id: number;
  divisionId: number;
  name: string;
  bnName: string;
  bbsCode: string | null;
  url: string | null;
  lat: string | null;
  lon: string | null;
}

export interface BdUpazilaRecord {
  id: number;
  districtId: number;
  name: string;
  bnName: string;
  areaType: string;
  bbsCode: string | null;
  url: string | null;
}

export interface BdUnionRecord {
  id: number;
  upazilaId: number;
  name: string;
  bnName: string;
  bbsCode: string | null;
  url: string | null;
}

export interface BdPostcodeRecord {
  divisionId: number;
  districtId: number;
  upazilaId: number | null;
  thana: string | null;
  postOffice: string | null;
  postcode: string;
}

export interface BangladeshLocationDataset {
  source: string;
  divisions: BdDivisionRecord[];
  districts: BdDistrictRecord[];
  upazilas: BdUpazilaRecord[];
  unions: BdUnionRecord[];
  postcodes: BdPostcodeRecord[];
}

let cachedDataset: BangladeshLocationDataset | null = null;
let seedPromise: Promise<void> | null = null;

function resolveDatasetPath(): string {
  const candidates = [
    path.resolve(process.cwd(), 'prisma/data/bangladesh-locations.json'),
    path.resolve(process.cwd(), 'server/prisma/data/bangladesh-locations.json'),
    path.resolve(__dirname, '../../prisma/data/bangladesh-locations.json'),
    path.resolve(__dirname, '../../../prisma/data/bangladesh-locations.json'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error('Could not locate server/prisma/data/bangladesh-locations.json');
}

export function getBangladeshLocationDataset(): BangladeshLocationDataset {
  if (!cachedDataset) {
    const filePath = resolveDatasetPath();
    cachedDataset = JSON.parse(fs.readFileSync(filePath, 'utf8')) as BangladeshLocationDataset;
  }
  return cachedDataset;
}

/**
 * Idempotently populates Bangladesh Divisions (8), Districts (64),
 * Upazilas (503) + City Corporations/Metro Thanas, and Unions (4,540) into PostgreSQL.
 * Preserves all existing records and foreign key relationships.
 */
export async function ensureLocationsSeeded(): Promise<void> {
  if (seedPromise) {
    return seedPromise;
  }

  seedPromise = (async () => {
    try {
      const dataset = getBangladeshLocationDataset();

      const [divCount, distCount, upazilaCount, unionCount] = await Promise.all([
        prisma.bdDivision.count(),
        prisma.bdDistrict.count(),
        prisma.bdUpazila.count(),
        prisma.bdUnion.count(),
      ]);

      if (
        divCount >= dataset.divisions.length &&
        distCount >= dataset.districts.length &&
        upazilaCount >= dataset.upazilas.length &&
        unionCount >= dataset.unions.length
      ) {
        return;
      }

      if (divCount < dataset.divisions.length) {
        await prisma.bdDivision.createMany({
          data: dataset.divisions,
          skipDuplicates: true,
        });
      }

      if (distCount < dataset.districts.length) {
        await prisma.bdDistrict.createMany({
          data: dataset.districts,
          skipDuplicates: true,
        });
      }

      if (upazilaCount < dataset.upazilas.length) {
        await prisma.bdUpazila.createMany({
          data: dataset.upazilas,
          skipDuplicates: true,
        });
      }

      if (unionCount < dataset.unions.length) {
        const batchSize = 1000;
        for (let i = 0; i < dataset.unions.length; i += batchSize) {
          await prisma.bdUnion.createMany({
            data: dataset.unions.slice(i, i + batchSize),
            skipDuplicates: true,
          });
        }
      }

      console.log(
        `📍 [BD LOCATIONS READY] Divisions: ${dataset.divisions.length}, Districts: ${dataset.districts.length}, Upazilas+Metro: ${dataset.upazilas.length}, Unions: ${dataset.unions.length}`
      );
    } catch (err) {
      console.error('⚠️ Failed to seed Bangladesh location dataset:', err);
      throw err;
    } finally {
      seedPromise = null;
    }
  })();

  return seedPromise;
}
