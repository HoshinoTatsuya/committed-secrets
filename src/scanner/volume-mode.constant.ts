/** A compose volume mount mode at the end of a value: `:ro`, `:rw,z`, `:cached`. */
export const VOLUME_MODE =
  /:(?:ro|rw|z|Z|cached|delegated|consistent|nocopy)(?:,(?:ro|rw|z|Z|cached|delegated|consistent|nocopy))*$/u;
