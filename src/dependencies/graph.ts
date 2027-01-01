// Pure dependency graph: "from blocks to". It never holds a cycle, a self link or two links for one pair.
import type { Range } from '../date/date';
import type { Dependency, DependencyInput, DependencyRejectReason, DependencyType } from '../types';

const TYPES: DependencyType[] = ['finish-to-start', 'start-to-start', 'finish-to-finish', 'start-to-finish'];
let ids = 0;

export class DependencyGraph {
  #links = new Map<string, Dependency>();
  /** The events each event blocks. */
  #out = new Map<string, Set<string>>();
  /** How many links point at each event. */
  #in = new Map<string, number>();

  get list(): Dependency[] {
    return [...this.#links.values()];
  }

  normalize(input: DependencyInput): Dependency {
    return {
      id: String(input?.id ?? `kairos-dependency-${++ids}`),
      fromId: String(input?.fromId ?? ''),
      toId: String(input?.toId ?? ''),
      type: input?.type ?? 'finish-to-start',
    };
  }

  /** Why the link cannot be added, or null. Without `has`, events are not required to exist yet. */
  validate(input: DependencyInput, has?: (eventId: string) => boolean): DependencyRejectReason | null {
    const fromId = String(input?.fromId ?? '');
    const toId = String(input?.toId ?? '');
    if (!fromId || !toId || !TYPES.includes(input.type ?? 'finish-to-start')) return 'invalid';
    if (fromId === toId) return 'self';
    if (this.#out.get(fromId)?.has(toId) || (input.id != null && this.#links.has(String(input.id)))) return 'duplicate';
    if (has && !(has(fromId) && has(toId))) return 'unknown-event';
    // Nothing can lead back to an event that nothing blocks; this keeps long chains linear in either order.
    return this.#in.get(fromId) && this.#reaches(toId, fromId) ? 'cycle' : null;
  }

  /** An explicit stack, so that long chains cannot overflow. */
  #reaches(start: string, goal: string): boolean {
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      for (const next of this.#out.get(stack.pop()!) ?? []) {
        if (next === goal) return true;
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    return false;
  }

  add(input: DependencyInput, has?: (eventId: string) => boolean): { dependency: Dependency; reason: DependencyRejectReason | null } {
    const reason = this.validate(input, has);
    const dependency = this.normalize(input);
    if (!reason) {
      this.#links.set(dependency.id, dependency);
      this.#in.set(dependency.toId, (this.#in.get(dependency.toId) ?? 0) + 1);
      const out = this.#out.get(dependency.fromId);
      if (out) out.add(dependency.toId);
      else this.#out.set(dependency.fromId, new Set([dependency.toId]));
    }
    return { dependency, reason };
  }

  remove(id: string): Dependency | undefined {
    const found = this.#links.get(id);
    if (!found) return;
    this.#links.delete(id);
    this.#out.get(found.fromId)!.delete(found.toId);
    this.#in.set(found.toId, this.#in.get(found.toId)! - 1);
    return found;
  }

  clear(): void {
    this.#links.clear();
    this.#out.clear();
    this.#in.clear();
  }
}

/** Whether the dates contradict the link. Ends are exclusive, so touching is allowed. */
export function isViolated(type: DependencyType, from: Range, to: Range): boolean {
  const source = type.startsWith('start') ? from.start : from.end;
  const target = type.endsWith('start') ? to.start : to.end;
  return target < source;
}
