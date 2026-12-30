// A goal is a specific answer to a prompt. Switching the two answers creates
// a second set of goals. Repeating a goal replaces its mark, never its count.
export function goalsFor(scenes) {
  return scenes.flatMap(scene => [1, 0].flatMap(side => scene.turns.map((turn, index) => ({
    key: `${scene.id}.${index}.${side}`,
    scene, side, turn,
    model: turn.replies[1 - side], answer: turn.replies[side]
  }))));
}

export function startScene(goals, scene, side = 1) {
  return goals.filter(goal => goal.scene === scene && goal.side === side);
}

export function results(goals, marks) {
  const ready = goals.filter(goal => marks[goal.key] === true);
  const review = goals.filter(goal => marks[goal.key] === false);
  return { ready, review, checked: ready.length + review.length };
}

export const speeds = [.75, .9, 1, 1.15];

export function restore(goals, saved) {
  const marks = {};
  for (const goal of goals) {
    const value = saved?.marks?.[goal.key];
    if (typeof value === "boolean") marks[goal.key] = value;
  }
  const scene = goals.find(goal => goal.scene.id === saved?.scene)?.scene || goals[0].scene;
  const side = saved?.side === 0 ? 0 : 1;
  const queue = startScene(goals, scene, side);
  // Reopen unfinished goals with the answer hidden. A review queue is a
  // snapshot for this visit. The individual marks survive between visits.
  const step = Number.isInteger(saved?.step) && saved.step >= 0 && saved.step <= queue.length &&
    queue.slice(0, saved.step).every(goal => Object.hasOwn(marks, goal.key)) ? saved.step : 0;
  return {
    scene: scene.id, side, step, marks,
    speed: speeds.includes(saved?.speed) ? saved.speed : 1,
    direct: saved?.direct === true
  };
}
