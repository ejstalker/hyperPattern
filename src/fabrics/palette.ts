/**
 * The fabric pickers shared by the 2D ribbon and the two 3D viewports.
 *
 * The 2D tool uses a compact bottom ribbon; the 3D viewports hang a single
 * vertical list under their Fabric button. Both apply one variant to whatever
 * is picked, and the menu also offers a row per piece when several are picked.
 */
import type { FabricLibrary, FabricVariant } from './library';
import { fabricColorHex } from './library';

export type FabricPalettePiece = {
  id: string;
  name: string;
  fabricId?: string | null;
};

export type FabricPaletteOptions = {
  pieces: readonly FabricPalettePiece[];
  /** Apply one fabric to the whole selection (null clears it). */
  onAssign: (pieceIds: string[], fabricId: string | null) => void;
  /** Apply a fabric to one piece, from its row. */
  onAssignOne?: (pieceId: string, fabricId: string | null) => void;
  /** Shown when nothing is picked. */
  emptyLabel?: string;
  /** Hide the Fabric / count heading (the host bar already says both). */
  showHead?: boolean;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function swatch(color: [number, number, number]): string {
  return fabricColorHex(color);
}

function optionLabel(variant: FabricVariant, library: FabricLibrary): string {
  const type = library.typeById(variant.typeId);
  return `${type?.name ?? 'Fabric'} · ${variant.name}`;
}

/**
 * Paint the palette into `container` and bind it. Calling it again after the
 * selection or the library changed is how every ribbon stays current.
 */
export function renderFabricPalette(
  container: HTMLElement,
  library: FabricLibrary | null,
  options: FabricPaletteOptions
): void {
  const pieces = options.pieces;
  const selectedIds = pieces.map((piece) => piece.id);
  const selectedFabric =
    pieces.length > 0 && pieces.every((piece) => (piece.fabricId ?? null) === (pieces[0]!.fabricId ?? null))
      ? pieces[0]!.fabricId ?? null
      : undefined;
  const countLabel =
    pieces.length === 0
      ? options.emptyLabel ?? 'Pick a piece'
      : `${pieces.length} piece${pieces.length === 1 ? '' : 's'}`;
  if (!library) {
    container.innerHTML = `<div class="fabric-palette-empty">No fabric library</div>`;
    return;
  }
  const types = library.types
    .map((type) => {
      const variants = library.variantsOf(type.id);
      if (variants.length === 0) return '';
      return `
        <div class="fabric-palette-group">
          <span class="fabric-palette-type">${escapeHtml(type.name)}</span>
          <div class="fabric-palette-chips" role="group" aria-label="${escapeHtml(type.name)}">
            ${variants
              .map(
                (variant) => `
              <button type="button" class="fabric-chip${
                selectedFabric === variant.id ? ' is-active' : ''
              }" data-fabric-id="${escapeHtml(variant.id)}" title="${escapeHtml(
                `${optionLabel(variant, library)} — ${type.physics.weight.toFixed(
                  2
                )}× weight, ${type.physics.stiffness.toFixed(2)}× stretch, ${type.physics.bend.toFixed(
                  2
                )}× bend`
              )}" ${pieces.length === 0 ? 'disabled' : ''}>
                <span class="fabric-chip-swatch" style="background:${swatch(variant.color)}"></span>
                <span class="fabric-chip-name">${escapeHtml(variant.name)}</span>
                ${variant.albedoImage ? '<span class="fabric-chip-tex" aria-hidden="true">▦</span>' : ''}
              </button>`
              )
              .join('')}
          </div>
        </div>`;
    })
    .join('');
  const perPiece =
    pieces.length > 1 && options.onAssignOne
      ? `<div class="fabric-palette-pieces">
          <span class="fabric-palette-pieces-label">Each piece</span>
          ${pieces
            .map(
              (piece) => `
            <label class="fabric-palette-piece">
              <span>${escapeHtml(piece.name || 'Piece')}</span>
              <select data-fabric-piece="${escapeHtml(piece.id)}" aria-label="${escapeHtml(
                `Fabric for ${piece.name || 'piece'}`
              )}">
                <option value="">No fabric</option>
                ${library.variants
                  .map(
                    (variant) =>
                      `<option value="${escapeHtml(variant.id)}"${
                        (piece.fabricId ?? '') === variant.id ? ' selected' : ''
                      }>${escapeHtml(optionLabel(variant, library))}</option>`
                  )
                  .join('')}
              </select>
            </label>`
            )
            .join('')}
        </div>`
      : '';
  container.innerHTML = `
    <div class="fabric-palette-head">
      <span class="fabric-palette-title">Fabric</span>
      <span class="fabric-palette-count">${escapeHtml(countLabel)}</span>
      <button type="button" class="fabric-chip fabric-chip-none${
        selectedFabric === null && pieces.length > 0 ? ' is-active' : ''
      }" data-fabric-id="" ${pieces.length === 0 ? 'disabled' : ''}>None</button>
    </div>
    <div class="fabric-palette-groups">${types}</div>
    ${perPiece}
  `;
  container.querySelectorAll<HTMLButtonElement>('button[data-fabric-id]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      if (selectedIds.length === 0) return;
      const id = button.dataset.fabricId ?? '';
      options.onAssign(selectedIds, id || null);
    });
  });
  container.querySelectorAll<HTMLSelectElement>('select[data-fabric-piece]').forEach((select) => {
    select.addEventListener('change', () => {
      const pieceId = select.dataset.fabricPiece;
      if (!pieceId) return;
      options.onAssignOne?.(pieceId, select.value || null);
    });
  });
}

export type FabricRibbonOptions = {
  /** The fabric shared by the target; undefined means they differ. */
  selectedFabric?: string | null;
  /** True when there is nothing to assign yet. */
  disabled?: boolean;
  /** The full list is open under the More button. */
  moreOpen?: boolean;
  onPick: (fabricId: string | null) => void;
  /** Open the full vertical list; offered only when not every fabric fits. */
  onMore?: () => void;
};

/** How many fabrics the quick row shows before folding the rest into More. */
export const FABRIC_QUICK_LIMIT = 4;

/**
 * How many of the leading quick choices fit beside a More button.
 * Widths are measured in display order; when one would overflow, it and the
 * rest of the row fold into More instead of making the bar scroll.
 */
export function fitFabricQuickOptions(
  widths: readonly number[],
  available: number,
  moreWidth: number,
  gap = 8,
  limit = FABRIC_QUICK_LIMIT
): { count: number; showMore: boolean } {
  let count = Math.min(widths.length, limit);
  const widthFor = (shown: number, withMore: boolean): number => {
    let total = 0;
    for (let index = 0; index < shown; index += 1) {
      total += widths[index]! + (index > 0 ? gap : 0);
    }
    if (withMore) total += (shown > 0 ? gap : 0) + moreWidth;
    return total;
  };
  while (count > 0 && widthFor(count, widths.length > count) > available) {
    count -= 1;
  }
  return { count, showMore: widths.length > count };
}

type FabricQuickChoice = {
  id: string | null;
  label: string;
  title: string;
  color: string | null;
  textured?: boolean;
};

/**
 * A compact row of the first few fabrics, with More for the rest: the
 * bottom-centre picker for the 2D pattern and its fabric pieces. The selected
 * fabric is kept first so it stays on screen. The full list is the vertical
 * menu the Single fabric button uses.
 */
export function renderFabricRibbon(
  container: HTMLElement,
  library: FabricLibrary | null,
  options: FabricRibbonOptions
): boolean {
  container.style.width = '';
  if (!library) {
    container.innerHTML = `<span class="fabric-palette-empty">No fabric library</span>`;
    return false;
  }
  const variants: FabricQuickChoice[] = [];
  for (const type of library.types) {
    for (const variant of library.variantsOf(type.id)) {
      variants.push({
        id: variant.id,
        label: variant.name,
        title: `${optionLabel(variant, library)} — ${type.physics.weight.toFixed(
          2
        )}× weight, ${type.physics.stiffness.toFixed(2)}× stretch, ${type.physics.bend.toFixed(
          2
        )}× bend`,
        color: swatch(variant.color),
        textured: Boolean(variant.albedoImage),
      });
    }
  }
  const activeVariant = variants.find((choice) => choice.id === options.selectedFabric);
  const none: FabricQuickChoice = {
    id: null,
    label: 'None',
    title: 'No fabric',
    color: null,
  };
  const ordered = activeVariant
    ? [activeVariant, none, ...variants.filter((choice) => choice.id !== activeVariant.id)]
    : [none, ...variants];
  const disabled = options.disabled ? ' disabled' : '';
  container.innerHTML = `<div class="fabric-ribbon" role="group" aria-label="Fabrics">
    ${ordered
      .map((choice) => {
        const active = choice.id === options.selectedFabric ? ' is-active' : '';
        if (choice.id === null) {
          return `<button type="button" class="fabric-chip fabric-chip-none${active}" data-fabric-id="" data-fabric-quick title="${escapeHtml(
            choice.title
          )}"${disabled}>None</button>`;
        }
        return `<button type="button" class="fabric-chip${active}" data-fabric-id="${escapeHtml(
          choice.id
        )}" data-fabric-quick title="${escapeHtml(choice.title)}"${disabled}>
          <span class="fabric-chip-swatch" style="background:${choice.color}"></span>
          <span class="fabric-chip-name">${escapeHtml(choice.label)}</span>
          ${choice.textured ? '<span class="fabric-chip-tex" aria-hidden="true">▦</span>' : ''}
        </button>`;
      })
      .join('')}
    <button type="button" class="fabric-chip fabric-chip-more" data-fabric-more
      aria-haspopup="listbox" aria-expanded="${options.moreOpen ? 'true' : 'false'}"
      title="All fabrics"${disabled}>More…</button>
  </div>`;
  const ribbon = container.querySelector('.fabric-ribbon') as HTMLElement;
  const quick = Array.from(
    ribbon.querySelectorAll<HTMLElement>('[data-fabric-quick]')
  );
  const more = ribbon.querySelector('[data-fabric-more]') as HTMLElement;
  const gap = Number.parseFloat(getComputedStyle(ribbon).columnGap) || 8;
  const widths = quick.map((chip) => chip.getBoundingClientRect().width);
  const moreWidth = more.getBoundingClientRect().width;
  const available =
    container.clientWidth ||
    (typeof window !== 'undefined' ? Math.min(window.innerWidth * 0.58, 640) : 640);
  const fit = fitFabricQuickOptions(widths, available, moreWidth, gap);
  quick.forEach((chip, index) => {
    chip.hidden = index >= fit.count;
  });
  more.hidden = !fit.showMore;
  let contentWidth = 0;
  for (let index = 0; index < fit.count; index += 1) {
    contentWidth += widths[index]! + (index > 0 ? gap : 0);
  }
  if (fit.showMore) contentWidth += (fit.count > 0 ? gap : 0) + moreWidth;
  if (Number.isFinite(available)) contentWidth = Math.min(contentWidth, available);
  container.style.width = `${Math.ceil(contentWidth)}px`;
  quick.forEach((chip) => {
    chip.addEventListener('click', (event) => {
      event.preventDefault();
      if (options.disabled) return;
      options.onPick(chip.dataset.fabricId || null);
    });
  });
  more.addEventListener('click', (event) => {
    event.preventDefault();
    if (options.disabled) return;
    options.onMore?.();
  });
  return fit.showMore;
}

export type FabricMenuOptions = FabricPaletteOptions;

/**
 * The 3D viewport's fabric menu: the same assignments as the palette, laid out
 * as one vertical list so it can hang under the Fabric button without covering
 * the viewport's tools.
 */
export function renderFabricMenu(
  container: HTMLElement,
  library: FabricLibrary | null,
  options: FabricMenuOptions
): void {
  const pieces = options.pieces;
  const selectedIds = pieces.map((piece) => piece.id);
  const selectedFabric =
    pieces.length > 0 &&
    pieces.every((piece) => (piece.fabricId ?? null) === (pieces[0]!.fabricId ?? null))
      ? pieces[0]!.fabricId ?? null
      : undefined;
  const countLabel =
    pieces.length === 0
      ? options.emptyLabel ?? 'Pick a piece'
      : `${pieces.length} piece${pieces.length === 1 ? '' : 's'}`;
  if (!library) {
    container.innerHTML = `<div class="fabric-palette-empty">No fabric library</div>`;
    return;
  }
  const disabled = pieces.length === 0 ? ' disabled' : '';
  const rows = library.types
    .map((type) => {
      const variants = library.variantsOf(type.id);
      if (variants.length === 0) return '';
      return `<span class="fabric-menu-type">${escapeHtml(type.name)}</span>
        ${variants
          .map(
            (variant) => `<button type="button" class="fabric-menu-row${
              selectedFabric === variant.id ? ' is-active' : ''
            }" data-fabric-id="${escapeHtml(variant.id)}" title="${escapeHtml(
              `${optionLabel(variant, library)} — ${type.physics.weight.toFixed(
                2
              )}× weight, ${type.physics.stiffness.toFixed(2)}× stretch, ${type.physics.bend.toFixed(
                2
              )}× bend`
            )}"${disabled}>
              <span class="fabric-chip-swatch" style="background:${swatch(variant.color)}"></span>
              <span class="fabric-menu-name">${escapeHtml(variant.name)}</span>
              ${variant.albedoImage ? '<span class="fabric-chip-tex" aria-hidden="true">▦</span>' : ''}
            </button>`
          )
          .join('')}`;
    })
    .join('');
  const perPiece =
    pieces.length > 1 && options.onAssignOne
      ? `<span class="fabric-menu-type">Each piece</span>
        ${pieces
          .map(
            (piece) => `<label class="fabric-menu-piece">
              <span>${escapeHtml(piece.name || 'Piece')}</span>
              <select data-fabric-piece="${escapeHtml(piece.id)}" aria-label="${escapeHtml(
                `Fabric for ${piece.name || 'piece'}`
              )}">
                <option value="">No fabric</option>
                ${library.variants
                  .map(
                    (variant) =>
                      `<option value="${escapeHtml(variant.id)}"${
                        (piece.fabricId ?? '') === variant.id ? ' selected' : ''
                      }>${escapeHtml(optionLabel(variant, library))}</option>`
                  )
                  .join('')}
              </select>
            </label>`
          )
          .join('')}`
      : '';
  container.innerHTML = `<div class="fabric-menu">
    ${
      options.showHead === false
        ? ''
        : `<div class="fabric-menu-head">
            <span class="fabric-menu-title">Fabric</span>
            <span class="fabric-menu-count">${escapeHtml(countLabel)}</span>
          </div>`
    }
    <button type="button" class="fabric-menu-row${
      selectedFabric === null ? ' is-active' : ''
    }" data-fabric-id=""${disabled}>None</button>
    ${rows}
    ${perPiece}
  </div>`;
  container.querySelectorAll<HTMLButtonElement>('button[data-fabric-id]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      if (selectedIds.length === 0) return;
      options.onAssign(selectedIds, button.dataset.fabricId || null);
    });
  });
  container.querySelectorAll<HTMLSelectElement>('select[data-fabric-piece]').forEach((select) => {
    select.addEventListener('change', () => {
      const pieceId = select.dataset.fabricPiece;
      if (!pieceId) return;
      options.onAssignOne?.(pieceId, select.value || null);
    });
  });
}
