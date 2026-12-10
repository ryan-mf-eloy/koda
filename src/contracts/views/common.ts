export type ID = string;
/** ISO-8601 timestamp. */
export type ISODate = string;

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'ai';

export interface User {
  id: ID;
  name: string;
  email: string;
  initials: string;
}
