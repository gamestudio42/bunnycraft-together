import { BLOCKS } from '../world/blocks.ts';
import { WORLD_HEIGHT } from '../world/Chunk.ts';
import type { World } from '../world/World.ts';
import type { CellChange, EditOp, StoredEdit } from '../net/session.ts';

const OPS: readonly EditOp[] = ['place', 'break', 'paint'];

export function isSharedCell(value: CellChange): boolean {
  if (!OPS.includes(value.op)) return false;
  if (!isStoredEdit(value)) return false;
  if (value.op === 'break') return value.id === 0;
  return value.id !== 0;
}

export function isStoredEdit(value: StoredEdit): boolean {
  return Number.isInteger(value.x) && Number.isInteger(value.y) && Number.isInteger(value.z)
    && Math.abs(value.x) <= 1_000_000 && Math.abs(value.z) <= 1_000_000
    && value.y >= 0 && value.y < WORLD_HEIGHT
    && Number.isInteger(value.id) && value.id >= 0 && value.id < BLOCKS.length;
}

/** Apply authoritative cells. Returns the cells that landed. Does not rebroadcast. */
export function applySharedCells(world: World, cells: readonly CellChange[]): CellChange[] {
  const applied: CellChange[] = [];
  const previous = world.onEdit;
  world.onEdit = null;
  try {
    for (const cell of cells) {
      if (!isSharedCell(cell)) continue;
      world.ensureChunk(cell.x >> 4, cell.z >> 4);
      if (world.getBlock(cell.x, cell.y, cell.z) === cell.id) {
        applied.push(cell);
        continue;
      }
      if (world.setBlock(cell.x, cell.y, cell.z, cell.id)) applied.push(cell);
    }
  } finally {
    world.onEdit = previous;
  }
  return applied;
}

/** Keep only edits the save format would accept, then store them on the world. */
export function importSharedEdits(world: World, edits: readonly StoredEdit[]): void {
  world.importEdits(edits.filter(isStoredEdit));
}
