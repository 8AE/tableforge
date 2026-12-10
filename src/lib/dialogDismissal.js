export function shouldDismissOnScrim(downTarget, clickTarget, scrim) {
  return Boolean(scrim) && downTarget === scrim && clickTarget === scrim;
}
