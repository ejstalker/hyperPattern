import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AvatarModal } from './AvatarModal';

describe('AvatarModal measurement files', () => {
  let root: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('downloads an avatar measurement set from the row button', async () => {
    const modal = new AvatarModal(root, { onClose: () => {} });
    await modal.open();

    const row = root.querySelector('.measure-set-row');
    expect(row?.querySelector('.measure-set-tab')).toBeTruthy();
    const download = row?.querySelector<HTMLButtonElement>('.measure-set-download');
    expect(download?.getAttribute('title')).toBe('Download Person 1 measurements');

    let downloaded = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloaded = this.download;
    });
    download!.click();
    click.mockRestore();

    expect(downloaded).toBe('Person-1-measurements.json');
    modal.close();
  });

  it('imports a measurement set picked from disk', async () => {
    const modal = new AvatarModal(root, { onClose: () => {} });
    await modal.open();
    const before = root.querySelectorAll('.measure-set-row').length;

    const picked: HTMLInputElement[] = [];
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
      this: HTMLInputElement
    ) {
      picked.push(this);
    });
    (root.querySelector('[data-set-act="import"]') as HTMLButtonElement).click();
    click.mockRestore();

    const input = picked[0]!;
    expect(input.type).toBe('file');
    expect(input.accept).toContain('.json');

    const file = new File(
      [
        JSON.stringify({
          format: 'hyperpattern.avatar-measurements',
          version: 1,
          name: 'Maya',
          unit: 'in',
          values: { height: 65, waist: 28 },
        }),
      ],
      'maya.json',
      { type: 'application/json' }
    );
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      expect(root.querySelector('.measure-set-tab.is-active .measure-set-name')?.textContent).toBe(
        'Maya'
      );
    });
    expect(root.querySelectorAll('.measure-set-row')).toHaveLength(before + 1);
    modal.close();
  });
});
