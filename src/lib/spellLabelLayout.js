const NUDGE = 4;
const NUDGES = 3;
const SIDE_STEPS = 4;

function overlap(item, dx, dy, placed, count) {
  const left = item.anchor.x - item.width / 2 + dx;
  const top = item.anchor.y + dy;
  let area = 0;
  for (let i = 0; i < count; i++) {
    const other = placed[i];
    const { anchor, width, height } = other.item;
    const otherLeft = anchor.x - width / 2 + other.dx;
    const otherTop = anchor.y + other.dy;
    const x = Math.min(left + item.width, otherLeft + width) - Math.max(left, otherLeft);
    const y = Math.min(top + item.height, otherTop + height) - Math.max(top, otherTop);
    if (x > 0 && y > 0) area += x * y;
  }
  return area;
}

// Anchors sit at the top centre of each unshifted rectangle.
export function layoutSpellLabels(items) {
  const results = items.map((item) => ({ item, id: item.id, dx: 0, dy: 0, leader: false }));
  results.sort(({ item: a }, { item: b }) =>
    a.anchor.y - b.anchor.y || a.anchor.x - b.anchor.x || (a.id > b.id) - (a.id < b.id));

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const { item } = result;
    let best = overlap(item, 0, 0, results, i);
    for (let step = 1; best && step <= NUDGES; step++) {
      const dy = step * NUDGE;
      const area = overlap(item, 0, dy, results, i);
      if (area < best) {
        best = area;
        result.dy = dy;
      }
    }
    for (let step = 0; best && step < SIDE_STEPS * 2; step++) {
      const dx = (Math.floor(step / 2) + 1) * item.width * (step % 2 ? -1 : 1);
      const area = overlap(item, dx, 0, results, i);
      if (area < best) {
        best = area;
        result.dx = dx;
        result.dy = 0;
      }
    }
    if (Math.hypot(result.dx, result.dy) > 8) {
      result.leader = true;
      result.x1 = item.anchor.x;
      result.y1 = item.anchor.y;
      result.x2 = item.anchor.x + result.dx;
      result.y2 = item.anchor.y + result.dy;
    }
  }

  for (const result of results) delete result.item;
  return results;
}
