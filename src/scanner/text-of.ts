/**
 * The file text or `null` for a binary one. UTF-16 (with or without a BOM, detected by zeros every other
 * byte at the start) is text: a secret in a file saved by a Windows editor
 * stays a secret, while the NUL of every second byte used to make it "binary".
 */
export function textOf(data: Buffer): string | null {
  if (data.length >= 2 && data[0] === 0xff && data[1] === 0xfe) {
    return data.subarray(2).toString('utf16le');
  }
  if (data.length >= 2 && data[0] === 0xfe && data[1] === 0xff) {
    // An odd tail is dropped, as without a BOM below: swap16 on an odd length throws a RangeError.
    const body = data.subarray(2, data.length - (data.length % 2));
    return Buffer.from(body).swap16().toString('utf16le');
  }
  const head = data.subarray(0, 8192);
  if (!head.includes(0)) {
    const text = data.toString('utf8');
    return text.startsWith('﻿') ? text.slice(1) : text;
  }
  // Without a BOM: in ASCII text in UTF-16 a zero is almost every second byte, and only it.
  const pairs = head.length >> 1;
  let evenZero = 0;
  let oddZero = 0;
  for (let index = 0; index < pairs * 2; index += 2) {
    evenZero += head[index] === 0 ? 1 : 0;
    oddZero += head[index + 1] === 0 ? 1 : 0;
  }
  if (pairs >= 4 && oddZero > pairs * 0.4 && evenZero === 0) {
    return data.subarray(0, data.length - (data.length % 2)).toString('utf16le');
  }
  if (pairs >= 4 && evenZero > pairs * 0.4 && oddZero === 0) {
    return Buffer.from(data.subarray(0, data.length - (data.length % 2)))
      .swap16()
      .toString('utf16le');
  }
  return null;
}
