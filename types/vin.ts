export type VinDecodeResult = {
  vin: string;
  status: string;
  year: string;
  make: string;
  model: string;
  trim: string;
  bodyClass: string;
  doors?: string;
  engineCylinders: string;
  displacementL: string;
  driveType: string;
  fuelType: string;
  primaryFuel?: string;
  secondaryFuel?: string;
  electrificationLevel?: string;
  plantCountry: string;
  dealerConfirmedConfiguration?: { trim?: string; cylinders?: string; drivetrain?: string; fuelType?: string; cab?: string; bed?: string; sources?: import("../lib/decision-engine/confirmed-configuration").ConfigurationSources };
};
