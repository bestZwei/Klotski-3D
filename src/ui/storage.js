// 安全存储：localStorage 优先，异常（隐私模式/禁用）时降级到内存 Map。
// 由 src/legacy/game.js 拆分而来。
export const STORAGE_KEY_PREFIX = "klotski3d_v7_";
const memoryStorage = new Map();

export function safeGet(key, fallback = null) {
  try {
    const v = window.localStorage.getItem(key);
    return v !== null ? v : memoryStorage.has(key) ? memoryStorage.get(key) : fallback;
  } catch (_) {
    return memoryStorage.has(key) ? memoryStorage.get(key) : fallback;
  }
}

export function safeSet(key, value) {
  const str = String(value);
  memoryStorage.set(key, str);
  try {
    window.localStorage.setItem(key, str);
  } catch (_) {}
}
