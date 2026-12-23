/** Dice: `/d20`, `/2d6+3`, `/r4.1`, `/3r6.0-1`. The world server rolls them, so a result cannot be made up. */
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
export interface SpecialDie { faces: readonly number[]; note: string }
/** Dice with a mean of 1 (except r100), for scaling an effect by luck. */
export const SPECIAL_DICE: Record<string, SpecialDie> = {
  'r4.0': { faces: [0, 1, 1, 2], note: '0, 1, 1, 2. variance 0.5' },
  'r4.1': { faces: [0, 1 / 2, 1 / 2, 3], note: '0, 0.5, 0.5, 3. variance 1.375' },
  'r6.0': { faces: [0, 1 / 2, 1 / 2, 1, 3 / 2, 5 / 2], note: '0, 0.5, 0.5, 1, 1.5, 2.5. variance 0.67' },
  'r8.0': { faces: [1 / 4, 1 / 4, 1 / 4, 1 / 4, 1, 1, 2, 3], note: 'four 0.25s, 1, 1, 2, 3. variance 0.91' },
  r100: { faces: range(0, 99), note: '0 to 99, for the chance of any action, such as convincing someone' }
};
export const COMMON_DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const;

export interface Roll { dice: string; faces: number[]; bonus: number; total: number }
const pattern = /^\/(\d{0,2})(d\d{1,4}|r\d{1,3}(?:\.\d)?)\s*([+-]\s*\d{1,5}(?:\.\d+)?)?$/i;
const tidy = (value: number) => Math.round(value * 1000) / 1000;

/** A whole number from 0 up to (not including) `count`, every one equally likely. */
export function secureIndex(count: number) {
  const limit = Math.floor(2 ** 32 / count) * count, word = new Uint32Array(1);
  do crypto.getRandomValues(word); while (word[0] >= limit);
  return word[0] % count;
}

/** Roll a dice command. Undefined when the text is not one or names a die that does not exist. */
export function roll(text: string, index: (count: number) => number = secureIndex): Roll | undefined {
  const match = pattern.exec(text.trim());
  if (!match) return undefined;
  const count = Number(match[1] || 1), die = match[2].toLowerCase(), bonus = Number((match[3] ?? '0').replace(/\s/g, ''));
  const sides = die[0] === 'd' ? Number(die.slice(1)) : 0, special = SPECIAL_DICE[die];
  if (count < 1 || (!special && (sides < 2 || sides > 1000))) return undefined;
  const faces = Array.from({ length: count }, () => special ? special.faces[index(special.faces.length)] : index(sides) + 1);
  return { dice: `${count > 1 ? count : ''}${die}${bonus ? `${bonus > 0 ? '+' : ''}${bonus}` : ''}`, faces, bonus, total: tidy(faces.reduce((sum, face) => sum + face, bonus)) };
}
export function rollText({ dice, faces, bonus, total }: Roll) {
  const parts = faces.map(tidy).join(' + ') + (bonus ? ` ${bonus > 0 ? '+' : '-'} ${Math.abs(bonus)}` : '');
  return `rolled ${dice}: ${faces.length > 1 || bonus ? `${parts} = ` : ''}${total}`;
}

/** Another result the dice of a rolled message could have had, written the same way. For show only. */
export function reroll(text: string) {
  const dice = /^rolled (\S+): /.exec(text)?.[1], result = dice && roll(`/${dice}`, (count) => Math.floor(Math.random() * count));
  return result ? rollText(result) : text;
}

/** What to say to a slash command that is not a die. */
export const diceHelp = () => `dice: /${COMMON_DICE.join(', /')}, or any /d2 to /d1000. ${Object.entries(SPECIAL_DICE).map(([name, die]) => `/${name} (${die.note})`).join('; ')}. add a count and a bonus: /2d6+3.`;
