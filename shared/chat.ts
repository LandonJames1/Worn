// An outfit can be saved with one tap. "items" just shows some clothes, such as five shirts that are nearly the same.
export type ChatCard = { kind: 'outfit' | 'items'; name: string; note: string; itemIds: string[] };
export type ChatMessage = { role: 'user'; text: string } | { role: 'assistant'; text: string; cards: ChatCard[] };

// The phone draws the closet as numbered sheets, so Claude can see every piece for the price of a few photos.
export const SHEET = { across: 5, down: 4 };
export const PER_SHEET = SHEET.across * SHEET.down;
export const MOST_SHEETS = 25;
export const MOST_CHARS = 2000;
