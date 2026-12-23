import { session } from './session.svelte';
import type { ChatMessage } from './protocol';

/** Split a message around the @names it pings. */
export function pingParts(message: ChatMessage) {
  const names = session.players.flatMap((player) => [player.name, player.uid]).sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return message.pings?.length && names.length ? message.text.split(new RegExp(`(@(?:${names.join('|')}))`, 'gi')).map((part) => ({ part, ping: part.startsWith('@') && part.length > 1 })) : [{ part: message.text, ping: false }];
}
