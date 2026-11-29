type Positioned = { id: string; position: number };

// The queue keeps the positions it already holds and hands them out in the requested order, so
// jobs outside the queue keep theirs. An order that is not exactly the current queue, such as one
// naming a job that is missing, foreign or repeated, gets no positions at all.
export function reassignPositions(
  current: readonly Positioned[],
  order: readonly string[],
): Positioned[] | undefined {
  const currentIds = new Set(current.map((job) => job.id));
  const orderIds = new Set(order);
  if (
    order.length !== current.length ||
    orderIds.size !== order.length ||
    !order.every((id) => currentIds.has(id))
  ) {
    return undefined;
  }
  const positions = current.map((job) => job.position).sort((a, b) => a - b);
  return order.map((id, index) => {
    const position = positions[index];
    if (position === undefined) {
      throw new Error("A queue order longer than the queue passed the length check");
    }
    return { id, position };
  });
}
