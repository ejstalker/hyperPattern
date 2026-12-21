import 'fake-indexeddb/auto';

// jsdom implements no object URLs, and the persistence layer hands image blobs
// out as object URLs. Without these the asset round trip cannot be exercised at
// all — which is how a save that dropped image bytes went unnoticed.
if (typeof URL.createObjectURL !== 'function') {
  const made = new Map<string, Blob>();
  let next = 0;
  URL.createObjectURL = (obj: Blob | MediaSource) => {
    const url = `blob:test/${++next}`;
    made.set(url, obj as Blob);
    return url;
  };
  URL.revokeObjectURL = (url: string) => {
    made.delete(url);
  };
  const originalFetch = globalThis.fetch?.bind(globalThis);
  if (originalFetch) {
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith('blob:test/')) {
        const blob = made.get(url);
        if (!blob) return new Response(null, { status: 404 });
        const bytes =
          typeof blob.arrayBuffer === 'function'
            ? await blob.arrayBuffer()
            : await new Promise<ArrayBuffer>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as ArrayBuffer);
                reader.onerror = () => reject(reader.error);
                reader.readAsArrayBuffer(blob);
              });
        return new Response(bytes, {
          status: 200,
          headers: { 'content-type': blob.type || 'application/octet-stream' },
        });
      }
      return originalFetch(input, init);
    };
  }
}
