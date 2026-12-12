const DAMM: readonly (readonly number[])[] = [
  [0, 3, 1, 7, 5, 9, 8, 6, 4, 2],
  [7, 0, 9, 2, 1, 5, 4, 8, 6, 3],
  [4, 2, 0, 6, 8, 7, 1, 3, 5, 9],
  [1, 7, 5, 0, 9, 8, 3, 4, 2, 6],
  [6, 1, 2, 3, 0, 4, 5, 9, 7, 8],
  [3, 6, 7, 4, 2, 0, 9, 5, 8, 1],
  [5, 8, 6, 9, 7, 2, 0, 1, 3, 4],
  [8, 9, 4, 5, 3, 6, 2, 0, 1, 7],
  [9, 4, 3, 8, 6, 1, 7, 2, 0, 5],
  [2, 5, 8, 1, 4, 3, 6, 7, 9, 0],
];

function dammCheckDigit(digits: string): number {
  let interim = 0;
  for (const digit of digits) interim = DAMM[interim][Number(digit)];
  return interim;
}

const ALIAS_POSITION_DIGITS = 3;

export function existingAlias(k: number): string {
  const position = String(k + 1).padStart(ALIAS_POSITION_DIGITS, "0");
  if (position.length > ALIAS_POSITION_DIGITS) {
    throw new RangeError(
      `cluster alias position ${k + 1} exceeds ${ALIAS_POSITION_DIGITS} digits`
    );
  }
  return `E${position}${dammCheckDigit(position)}`;
}
