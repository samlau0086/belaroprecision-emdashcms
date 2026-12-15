export async function fetchRfqAttachment(id, fetcher = fetch) {
  const response = await fetcher(`/_emdash/api/plugins/belaro-rfq/attachment?id=${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
    headers: { 'X-EmDash-Request': '1' },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('ATTACHMENT_DOWNLOAD_FAILED');
  return response.blob();
}
