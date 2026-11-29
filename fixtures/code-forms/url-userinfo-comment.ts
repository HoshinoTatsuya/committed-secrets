  try {
    const parsed = new URL(url);
    const asciiHost = parsed.hostname;
    const unicodeHost = toUnicodeHost(asciiHost);

    // If the conversion changed nothing, return the original string without extra allocations
    if (unicodeHost === asciiHost) {
      return url;
    }

    // Assemble the URL from parts, replacing ONLY the host.
    // Why not url.replace(asciiHost, ...): String.replace without the 'g' flag
    // replaces the FIRST occurrence. If the host occurs earlier (in userinfo,
    // "https://user:xn--...@xn--...", in the scheme and so on), the replacement lands in the wrong place and
    // spoils the credentials and the URL structure.
    // Why not parsed.toString(): WHATWG URL encodes a non-ASCII host again
    // into punycode on serialization. The string is assembled by hand, only for
    // display, with the original (percent-)encoding of the other parts.
    const auth = parsed.username
      ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ''}@`
      : '';
    const portPart = parsed.port ? `:${parsed.port}` : '';

    return `${parsed.protocol}//${auth}${unicodeHost}${portPart}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch (error) {
