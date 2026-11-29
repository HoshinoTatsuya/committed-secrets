/** The number of characters as Python counts it (`len`): code points, not UTF-16 units. */
export const codePoints = (text: string): number => [...text].length;
