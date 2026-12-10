export function getUpdateDismissDelay(active, paused, resumed) {
  if (!active || paused) return null;
  return resumed ? 3000 : 5000;
}
