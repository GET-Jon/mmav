import { resolveSemanticFuelType } from "./vehicle-identity";

export type CandidateVinIdentity = {
  year: number | null;
  make: string;
  model: string;
  trim: string;
  bodyType: string;
  drivetrain: string;
  fuelType: string;
  primaryFuel?: string;
  secondaryFuel?: string;
  electrificationLevel?: string;
  doors: number | null;
  cylinders: number | null;
};

export async function decodeCandidateVinIdentity(
  vin: string,
): Promise<CandidateVinIdentity | null> {
  const normalizedVin = vin.trim().toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(normalizedVin)) return null;

  try {
    const response = await fetch(
      `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(
        normalizedVin,
      )}?format=json`,
      // VIN-decoded manufacturer identity is stable. Reuse successful fetch
      // responses across overlapping market searches rather than repeatedly
      // calling the public NHTSA service for the same VIN.
      { next: { revalidate: 60 * 60 * 24 * 30 }, signal: AbortSignal.timeout(4500) },
    );
    if (!response.ok) return null;

    const payload = (await response.json()) as {
      Results?: Array<Record<string, string>>;
    };
    const row = payload.Results?.[0];
    if (!row) return null;

    const make = String(row.Make || "").trim();
    const model = String(row.Model || "").trim();
    const trim = String(row.Trim || row.Series || "").trim();

    return {
      year: Number(row.ModelYear || 0) || null,
      make,
      model,
      trim,
      bodyType: String(row.BodyClass || "").trim(),
      drivetrain: String(row.DriveType || "").trim(),
      fuelType: resolveSemanticFuelType({
        make,
        model,
        trim,
        fuelType: row.FuelTypePrimary || "",
        secondaryFuel: row.FuelTypeSecondary,
        electrificationLevel: row.ElectrificationLevel,
      }),
      primaryFuel: row.FuelTypePrimary || "",
      secondaryFuel: row.FuelTypeSecondary || "",
      electrificationLevel: row.ElectrificationLevel || "",
      doors: Number(row.Doors || 0) || null,
      cylinders: Number(row.EngineCylinders || 0) || null,
    };
  } catch {
    return null;
  }
}

