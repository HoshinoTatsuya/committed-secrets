/**
 * An authorization header value of ANY scheme: an optional scheme as a word and
 * the credentials as one word without `=` and `,` inside (except base64 padding):
 * `ApiKey …`, `HMAC …`, `SSWS …`, a raw token without a scheme. `Digest username="…",
 * realm=…` is a parameter list, not one value: it does not fit.
 */
export const AUTH_HEADER_VALUE = /^(?:(?<scheme>[A-Za-z][\w-]*)\s+)?(?<credential>[^\s,=]+={0,2})$/u;
