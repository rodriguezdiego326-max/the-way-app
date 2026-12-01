export async function fetchJsonAsset<T>(relativePath: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}${relativePath}`);
  if (!res.ok) throw new Error(`Asset not found: ${relativePath} (${res.status})`);
  return (await res.json()) as T;
}
