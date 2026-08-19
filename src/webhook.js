export function incomingMessageEvents(payload) {
  const events = [];

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      for (const message of value.messages ?? []) {
        const contact = (value.contacts ?? []).find((candidate) => candidate.wa_id === message.from);
        events.push({
          from: message.from,
          name: contact?.profile?.name ?? "",
          message
        });
      }
    }
  }

  return events;
}

export function interactiveReplyId(message) {
  if (message.type !== "interactive") return null;
  return message.interactive?.list_reply?.id ?? message.interactive?.button_reply?.id ?? null;
}

export function textBody(message) {
  if (message.type !== "text") return "";
  return message.text?.body ?? "";
}
