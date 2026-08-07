// Attachments go up as raw bytes with the name in the query — the api() helper is JSON-only,
// so this is the one endpoint that talks to fetch directly.
export interface Upload {
  path: string; // vault-relative path the agent reads, after any conversion
  name: string; // her original filename
  note: string; // how the agent should open it
  line: string; // the exact line to append to her message, written by the server
}

// What the file picker accepts. .pptx/.docx are converted server-side; the rest are read as-is.
export const ACCEPT = '.pdf,.pptx,.docx,.txt,.md,.png,.jpg,.jpeg,.gif,.webp';

export async function uploadFile(file: File): Promise<Upload> {
  const res = await fetch(`/api/uploads?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { message?: string }).message ?? `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as Upload;
}
