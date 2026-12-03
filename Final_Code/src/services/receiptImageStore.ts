import { Directory, File, Paths } from 'expo-file-system';

/**
 * Receipt photos are temporary by default: they are deleted once the scanned
 * transaction is saved or discarded. Only when the user ticks "Keep receipt image"
 * is a copy stored in the app's private documents folder.
 */

export function deleteImage(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn('Could not delete receipt image', e);
  }
}

export async function keepImage(tempUri: string): Promise<string> {
  const dir = new Directory(Paths.document, 'receipts');
  if (!dir.exists) dir.create({ intermediates: true });
  const dest = new File(dir, `receipt-${Date.now()}.jpg`);
  await new File(tempUri).copy(dest);
  return dest.uri;
}
