/**
 * The only raw store fields anything reads later (classification store genres). Keeping just
 * these stops every listing from storing its full provider payload (about 5 KB each).
 */
export function slimAppleRawMetadata(result: { genres?: string[] | undefined }): Record<string, unknown> {
  return result.genres ? { genres: result.genres } : {};
}

export function slimGooglePlayRawMetadata(result: { genreId?: string | null | undefined }): Record<string, unknown> {
  return result.genreId ? { genreId: result.genreId } : {};
}
