type ValueKind = "null" | "boolean" | "number" | "string" | "array" | "object";

// Maps every path in a JSON value to the kinds found there. Array elements share the path
// segment "[]", so the number of profiles or plates does not count as a difference.
export type ResponseShape = Map<string, Set<ValueKind>>;

function kindOf(value: unknown): ValueKind {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  const kind = typeof value;
  switch (kind) {
    case "boolean":
    case "number":
    case "string":
    case "object":
      return kind;
    default:
      throw new TypeError(`${kind} is not a JSON value`);
  }
}

export function responseShape(value: unknown): ResponseShape {
  const shape: ResponseShape = new Map();
  const visit = (node: unknown, path: string): void => {
    const kinds = shape.get(path) ?? new Set<ValueKind>();
    kinds.add(kindOf(node));
    shape.set(path, kinds);
    if (Array.isArray(node)) {
      for (const element of node) {
        visit(element, `${path}[]`);
      }
    } else if (typeof node === "object" && node !== null) {
      for (const [key, child] of Object.entries(node)) {
        visit(child, `${path}.${key}`);
      }
    }
  };
  visit(value, "$");
  return shape;
}

export type ShapeDifference =
  | { path: string; change: "removed"; recorded: ValueKind[] }
  | { path: string; change: "added"; live: ValueKind[] }
  | { path: string; change: "retyped"; recorded: ValueKind[]; live: ValueKind[] };

function sorted(kinds: Set<ValueKind>): ValueKind[] {
  return [...kinds].toSorted();
}

function sameKinds(a: Set<ValueKind>, b: Set<ValueKind>): boolean {
  return a.size === b.size && [...a].every((kind) => b.has(kind));
}

// Paths below a removed or added path are left out: they follow from the parent and would only
// bury it.
export function compareShapes(recorded: unknown, live: unknown): ShapeDifference[] {
  const recordedShape = responseShape(recorded);
  const liveShape = responseShape(live);
  const differences: ShapeDifference[] = [];
  const reported: string[] = [];
  const belowReported = (path: string): boolean =>
    reported.some((parent) => path.startsWith(`${parent}.`) || path.startsWith(`${parent}[]`));

  const paths = [...new Set([...recordedShape.keys(), ...liveShape.keys()])].toSorted();
  for (const path of paths) {
    if (belowReported(path)) {
      continue;
    }
    const recordedKinds = recordedShape.get(path);
    const liveKinds = liveShape.get(path);
    if (liveKinds === undefined && recordedKinds !== undefined) {
      differences.push({ path, change: "removed", recorded: sorted(recordedKinds) });
      reported.push(path);
    } else if (recordedKinds === undefined && liveKinds !== undefined) {
      differences.push({ path, change: "added", live: sorted(liveKinds) });
      reported.push(path);
    } else if (
      recordedKinds !== undefined &&
      liveKinds !== undefined &&
      !sameKinds(recordedKinds, liveKinds)
    ) {
      differences.push({
        path,
        change: "retyped",
        recorded: sorted(recordedKinds),
        live: sorted(liveKinds),
      });
    }
  }
  return differences;
}
