export async function copyText(text, {
  navigator: browser = globalThis.navigator,
  document: page = globalThis.document,
  input,
} = {}) {
  try {
    if (browser?.clipboard?.writeText) {
      await browser.clipboard.writeText(text);
      return 'copied';
    }
  } catch {
    // Clipboard permissions can be denied even in a secure context.
  }

  if (input?.isConnected) {
    input.focus();
    input.select();
    try {
      if (page?.execCommand?.('copy')) return 'copied';
    } catch {
      // Leave the text selected for a keyboard copy.
    }
  }
  return 'manual';
}
