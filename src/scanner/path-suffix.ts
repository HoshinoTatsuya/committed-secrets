/** The name extension, like Python `Path.suffix`: empty for `.env`, `.example` for `.env.example`. */
export function pathSuffix(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot) : '';
}
