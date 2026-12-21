import { describe, expect, it } from 'vitest';
import { importAvatarMeasurements, loadAvatarLibrary } from './avatarLibrary';
import { newAvatar } from '../project/avatars';
import { parseAvatarMeasurementsFile, serializeAvatarMeasurements } from '../project/avatarMeasurementsFile';

describe('importAvatarMeasurements', () => {
  it('adds an imported set as a new active avatar and fills mandatory defaults', async () => {
    const beforeCount = (await loadAvatarLibrary()).sets.length;
    const source = newAvatar('Maya', 'in');
    source.kind = '3d';
    source.gender = 0.2;
    source.values = { height: 65, waist: 28 };
    const parsed = parseAvatarMeasurementsFile(serializeAvatarMeasurements(source));

    const library = await importAvatarMeasurements(parsed);
    expect(library.sets).toHaveLength(beforeCount + 1);
    const added = library.sets.find((set) => set.id === library.activeId)!;
    expect(added.name).toBe('Maya');
    expect(added.unit).toBe('in');
    expect(added.kind).toBe('3d');
    expect(added.gender).toBe(0.2);
    expect(added.values.waist).toBe(28);
    expect(added.values.inseam).toBeGreaterThan(0);
  });

  it('keeps imported names unique', async () => {
    const first = await importAvatarMeasurements({
      name: 'Alex',
      unit: 'cm',
      kind: '2d',
      gender: 0.5,
      decoupled: false,
      values: { height: 170 },
    });
    const firstActiveId = first.activeId;
    const second = await importAvatarMeasurements({
      name: 'Alex',
      unit: 'cm',
      kind: '2d',
      gender: 0.5,
      decoupled: false,
      values: { height: 170 },
    });
    expect(second.sets.filter((set) => set.name.startsWith('Alex'))).toHaveLength(2);
    expect(second.activeId).not.toBe(firstActiveId);
  });
});
