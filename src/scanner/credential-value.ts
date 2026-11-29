import { URL_PLACEHOLDERS } from './secret-rules';
import { isPlaceholder } from './secret-value';

/**
 * A password without a lower length bound, where the form itself says "this is a password":
 * a URL, `curl -u login:password`, `sshpass -p`, base64 "login:password".
 * A three-letter password is a password too; placeholders (`password`, `<pw>`) are not.
 */
export function isCredential(value: string, placeholders: ReadonlySet<string>): boolean {
  return (
    value !== '' &&
    !/\s/u.test(value) &&
    !isPlaceholder(value, placeholders) &&
    !URL_PLACEHOLDERS.has(value.toLowerCase())
  );
}
