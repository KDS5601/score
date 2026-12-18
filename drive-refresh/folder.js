const folder = 'https://drive.google.com/drive/folders/1-vN954CYbRm3fh4buzOFPUWcxWZ_WgZG';

async function readFolder() {
  const response = await fetch(folder + '?t=' + Date.now(), {
    credentials: 'omit', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) return [];
  const html = await response.text();
  const ids = new Set();
  for (const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const id = row.match(/^<tr\b[^>]*\bdata-id="([\w-]{10,100})"/i)?.[1];
    if (id && /data-tooltip="[^"]*\.(?:jpe?g|png|webp|gif|avif)(?:\s|")/i.test(row)) {
      ids.add(id);
    }
  }
  return [...ids];
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message !== 'readFolder') return;
  readFolder().then(reply, () => reply([]));
  return true;
});
