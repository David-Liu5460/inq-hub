type Row = { ID: string; At: number };

export function startReading(chat: string, rows: Row[], now = Date.now()) {
  // WhatsApp timestamps have second precision. Remember messages already
  // visible in the same second, even if a later poll reorders them.
  return {
    chat,
    since: Math.floor(now / 1000) * 1000,
    existing: new Set(rows.map((row) => row.ID)),
  };
}

export function shouldRead(
  session: ReturnType<typeof startReading> | undefined,
  chat: string,
  row: Row,
  text: string,
  recentUnread = false,
) {
  if (
    !session ||
    session.chat !== chat ||
    (!recentUnread && row.At < session.since) ||
    session.existing.has(row.ID)
  )
    return false;
  // A conservative local filter. Only the selected text goes to the
  // translation service, which detects the actual source language.
  const words = text.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, "").trim();
  return !/\p{Script=Han}/u.test(words) && /[a-z]{2}/i.test(words);
}
