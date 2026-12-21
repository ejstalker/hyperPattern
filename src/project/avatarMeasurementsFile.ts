import type { Avatar, AvatarKind } from './avatars';
import { MEASUREMENT_FIELDS } from './measurements';
import type { UnitDisplay } from './types';

export const AVATAR_MEASUREMENTS_FORMAT = 'hyperpattern.avatar-measurements';
export const AVATAR_MEASUREMENTS_VERSION = 1;

const KNOWN_MEASUREMENT_IDS = new Set(MEASUREMENT_FIELDS.map((field) => field.id));

export type ImportedAvatarMeasurements = {
  name: string;
  unit: UnitDisplay;
  kind: AvatarKind;
  gender: number;
  decoupled: boolean;
  values: Record<string, number>;
  manual?: string[];
  sdfResolution?: number;
};

type AvatarMeasurementsFile = ImportedAvatarMeasurements & {
  format: typeof AVATAR_MEASUREMENTS_FORMAT;
  version: typeof AVATAR_MEASUREMENTS_VERSION;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function serializeAvatarMeasurements(avatar: Avatar): string {
  const values: Record<string, number> = {};
  for (const [id, value] of Object.entries(avatar.values)) {
    if (Number.isFinite(value)) values[id] = value;
  }
  const manual = (avatar.manual ?? []).filter((field) => typeof field === 'string');
  const file: AvatarMeasurementsFile = {
    format: AVATAR_MEASUREMENTS_FORMAT,
    version: AVATAR_MEASUREMENTS_VERSION,
    name: avatar.name,
    unit: avatar.unit,
    kind: avatar.kind === '3d' ? '3d' : '2d',
    gender: Number.isFinite(avatar.gender) ? Math.min(1, Math.max(0, avatar.gender)) : 0.5,
    decoupled: avatar.decoupled === true,
    values,
    ...(manual.length ? { manual } : {}),
    ...(typeof avatar.sdfResolution === 'number' &&
    Number.isFinite(avatar.sdfResolution) &&
    avatar.sdfResolution > 0
      ? { sdfResolution: avatar.sdfResolution }
      : {}),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function parseAvatarMeasurementsFile(text: string): ImportedAvatarMeasurements {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON');
  }
  if (!isRecord(raw)) throw new Error('That file does not contain an avatar measurement set');
  if (typeof raw.format === 'string' && raw.format !== AVATAR_MEASUREMENTS_FORMAT) {
    throw new Error('That file is not an avatar measurement set');
  }
  if (typeof raw.version === 'number' && raw.version > AVATAR_MEASUREMENTS_VERSION) {
    throw new Error(`Unsupported avatar measurement set version ${raw.version}`);
  }
  if (!isRecord(raw.values)) throw new Error('That measurement set has no values');

  const values: Record<string, number> = {};
  for (const [id, value] of Object.entries(raw.values)) {
    if (!KNOWN_MEASUREMENT_IDS.has(id)) continue;
    const number =
      typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (Number.isFinite(number)) values[id] = number;
  }

  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Imported avatar';
  const unit: UnitDisplay = raw.unit === 'in' ? 'in' : 'cm';
  const kind: AvatarKind = raw.kind === '3d' ? '3d' : '2d';
  const gender =
    typeof raw.gender === 'number' && Number.isFinite(raw.gender)
      ? Math.min(1, Math.max(0, raw.gender))
      : 0.5;
  const manual = Array.isArray(raw.manual)
    ? raw.manual.filter((field): field is string => typeof field === 'string')
    : [];
  const sdfResolution =
    typeof raw.sdfResolution === 'number' &&
    Number.isFinite(raw.sdfResolution) &&
    raw.sdfResolution > 0
      ? raw.sdfResolution
      : undefined;

  return {
    name,
    unit,
    kind,
    gender,
    decoupled: raw.decoupled === true,
    values,
    ...(manual.length ? { manual } : {}),
    ...(sdfResolution !== undefined ? { sdfResolution } : {}),
  };
}

export function avatarMeasurementsFileName(name: string): string {
  const base = name
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base.length ? base : 'avatar'}-measurements.json`;
}
