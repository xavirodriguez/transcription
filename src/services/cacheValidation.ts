/**
 * Comprueba de forma pura si una entrada en caché parece vacía o truncada
 * comparando su tamaño real con content-length cuando el servidor lo informa.
 */
export function isCachedEntryIncomplete(
  actualBytes: number,
  contentLengthHeader: string | null
): { incomplete: boolean; reason: string } {
  if (!Number.isFinite(actualBytes) || actualBytes <= 0) {
    return { incomplete: true, reason: 'Archivo vacío (0 bytes)' };
  }
  if (contentLengthHeader) {
    const expected = Number(contentLengthHeader);
    if (Number.isFinite(expected) && expected > 0 && actualBytes < expected) {
      return {
        incomplete: true,
        reason: `Descarga truncada (${actualBytes} de ${expected} bytes)`,
      };
    }
  }
  return { incomplete: false, reason: '' };
}
