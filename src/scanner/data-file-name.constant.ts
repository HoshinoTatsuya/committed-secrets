/**
 * The value is a file name or a path without `./` (`gl-secret-detection-report.json`,
 * `keys/client-secret.json`, `tls/server.key`): a reference to a file, not a literal.
 * Narrow, so that a secret with an appended extension stays a finding: the directories and the name are
 * lower-case words separated by `-`, `_` or `.`, the extension is from the list of data,
 * report and key file formats. `Zq8vR2mT7x.json` (mixed case) and
 * `abc.def` (an extension not from the list) are still literals.
 */
export const DATA_FILE_NAME =
  /^(?:[a-z0-9_.-]+\/)*[a-z0-9]+(?:[-_.][a-z0-9]+)*\.(?:json|ya?ml|xml|sarif|txt|csv|log|html?|toml|ini|env|pem|key|crt|cer|p12|pfx|jks)$/u;
