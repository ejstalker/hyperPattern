import { describe, expect, it } from 'vitest';
import { newAvatar } from './avatars';
import {
  AVATAR_MEASUREMENTS_FORMAT,
  avatarMeasurementsFileName,
  parseAvatarMeasurementsFile,
  serializeAvatarMeasurements,
} from './avatarMeasurementsFile';

describe('avatar measurements file', () => {
  it('round-trips an avatar measurement set', () => {
    const avatar = newAvatar('Maya', 'in');
    avatar.kind = '3d';
    avatar.gender = 0.25;
    avatar.decoupled = true;
    avatar.sdfResolution = 48;
    avatar.manual = ['bust'];
    avatar.values = { ...avatar.values, height: 65, waist: 28.5, highBust: 36 };

    const text = serializeAvatarMeasurements(avatar);
    const raw = JSON.parse(text) as { format: string; values: Record<string, number> };
    expect(raw.format).toBe(AVATAR_MEASUREMENTS_FORMAT);
    expect(raw.values.waist).toBe(28.5);

    const parsed = parseAvatarMeasurementsFile(text);
    expect(parsed).toMatchObject({
      name: 'Maya',
      unit: 'in',
      kind: '3d',
      gender: 0.25,
      decoupled: true,
      sdfResolution: 48,
      manual: ['bust'],
    });
    expect(parsed.values.height).toBe(65);
    expect(parsed.values.waist).toBe(28.5);
    expect(parsed.values.highBust).toBe(36);
  });

  it('accepts a bare measurement object and ignores unknown values', () => {
    const parsed = parseAvatarMeasurementsFile(
      JSON.stringify({
        name: 'Sam',
        unit: 'in',
        values: { height: '64', waist: 27, notAField: 99, bust: 'nope' },
      })
    );
    expect(parsed.name).toBe('Sam');
    expect(parsed.unit).toBe('in');
    expect(parsed.kind).toBe('2d');
    expect(parsed.gender).toBe(0.5);
    expect(parsed.values).toEqual({ height: 64, waist: 27 });
  });

  it('rejects invalid or unrelated files', () => {
    expect(() => parseAvatarMeasurementsFile('{')).toThrow('valid JSON');
    expect(() => parseAvatarMeasurementsFile('[]')).toThrow('avatar measurement set');
    expect(() => parseAvatarMeasurementsFile('{"name":"x"}')).toThrow('no values');
    expect(() =>
      parseAvatarMeasurementsFile(JSON.stringify({ format: 'something-else', values: {} }))
    ).toThrow('not an avatar measurement set');
    expect(() =>
      parseAvatarMeasurementsFile(
        JSON.stringify({ format: AVATAR_MEASUREMENTS_FORMAT, version: 2, values: {} })
      )
    ).toThrow('version 2');
  });

  it('builds a safe file name', () => {
    expect(avatarMeasurementsFileName('Person 1')).toBe('Person-1-measurements.json');
    expect(avatarMeasurementsFileName('  Maya / Studio  ')).toBe('Maya-Studio-measurements.json');
    expect(avatarMeasurementsFileName('   ')).toBe('avatar-measurements.json');
  });
});
