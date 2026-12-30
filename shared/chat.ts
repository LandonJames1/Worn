// An outfit can be saved with one tap. "items" just shows some clothes, such as five shirts that are nearly the same.
export type ChatCard = { kind: 'outfit' | 'items'; name: string; note: string; itemIds: string[] };
// A planned trip. Its outfits are the outfit cards of the same answer. itemIds are extra pieces to bring.
// tripId is set when this adds to a trip that is already saved.
export type ChatTrip = { tripId: string | null; destination: string; startDate: string | null; endDate: string | null; itemIds: string[] };
// Something to buy. search is what to look for in stores, and itemIds are pieces it would go with.
export type ChatBuy = { name: string; note: string; search: string; itemIds: string[] };
export const MOST_SEARCH = 100;
// remember is something lasting they said about their taste. It is only added to My style if they tap the button.
export type ChatAnswer = { text: string; cards: ChatCard[]; trip: ChatTrip | null; remember: string | null; buy: ChatBuy[] };
// photo is something they are asking about, such as a jacket in a store, as a JPEG. itemId is the piece a question is about.
export type ChatMessage = { role: 'user'; text: string; photo?: string | null; itemId?: string | null } | ({ role: 'assistant' } & ChatAnswer);

// The phone draws the closet as numbered sheets, so Claude can see every piece for the price of a few photos.
export const SHEET = { across: 5, down: 4 };
export const PER_SHEET = SHEET.across * SHEET.down;
export const MOST_SHEETS = 25;
export const MOST_CHARS = 2000;
// Photos are sent again with every message, so only the newest ones are kept in a long chat.
export const MOST_PHOTOS = 3;
