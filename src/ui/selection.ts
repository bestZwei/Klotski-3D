/**
 * 射线穿透选择：hits 按「离相机由近到远」排列。
 * 当前命中的是外壳时，再点一次要切到射线上下一个块；到最里面则绕回第一个。
 */

/** 返回下一个应被选中的 blockId；hits 为空时返回 null。 */
export function nextRayBlockId(hits: readonly string[], selectedId: string | null): string | null {
  if (hits.length === 0) return null;
  const index = selectedId ? hits.indexOf(selectedId) : -1;
  // index === -1：当前选中块不在射线命中列表里，从头开始。
  return hits[(index + 1 + hits.length) % hits.length];
}
