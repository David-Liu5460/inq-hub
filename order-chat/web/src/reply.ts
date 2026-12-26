const han = /\p{Script=Han}/u;
export function needsEnglish(draft: string, enabled: boolean) {
  return enabled && han.test(draft.replace(/(?:https?:\/\/|www\.)\S+/gi, ""));
}

// An empty result must disable both the keyboard and the button send paths.
export function replyText(
  draft: string,
  translate: boolean,
  composing: boolean,
  translation: string,
) {
  if (composing || !draft.trim()) return "";
  if (!translate) return draft.trim();
  return han.test(translation) || [...translation].length > 4000
    ? ""
    : translation.trim();
}
