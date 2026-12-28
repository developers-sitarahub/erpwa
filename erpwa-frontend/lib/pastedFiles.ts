/** The files in a paste. Empty when it is really text. */
export function getPastedFiles(data: DataTransfer | null): File[] {
  const files = Array.from(data?.files ?? []);
  const text = data?.getData("text/plain").trim();
  // Word and Excel add a picture of copied text. Macs add the names of files.
  const isText = !!text && !files.some((file) => text.includes(file.name));
  return isText ? [] : files;
}
