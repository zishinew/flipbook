/** What went wrong, in words a person can act on. Errors from Python, the browser and our own code all
 *  end up on screen through this: ours are already plain, the rest are translated or replaced. */
export function friendly(e: unknown, fallback = "Something went wrong. Try again."): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const msg = raw.trim().split("\n").filter(Boolean).pop() ?? "";
  if (!msg) return fallback;
  if (/NotReadable|could not be read|permission problems/i.test(raw))
    return "Couldn't read a file from your project. It may have moved. Open the folder again.";
  if (/memory|allocation|RangeError|Out of bounds/i.test(raw)) return "Ran out of memory. Close other tabs and try again.";
  if (/Failed to fetch|NetworkError|Failed to load|network/i.test(raw)) return "Couldn't load Flipbook. Check your connection and try again.";
  if (/couldn't decode|decodeAudioData|EncodingError|Unable to decode/i.test(raw))
    return "One of the sounds couldn't be read. Export it from FL Studio again as a WAV.";
  if (/NotSupportedError|VideoEncoder|codec/i.test(raw)) return "This browser can't make the video. Use Chrome or Edge on a computer.";
  // code-shaped messages mean nothing to anyone: Python tracebacks, JS type errors
  if (/Traceback|TypeError|ReferenceError|undefined|null|Error:|\w+Error\b|File "|line \d+|\bat \w+ \(/.test(msg) || msg.length > 180)
    return fallback;
  return msg;
}
