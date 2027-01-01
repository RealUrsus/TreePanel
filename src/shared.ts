// The scripts that the plugin shares with the panel (plain JavaScript), typed.
import { SearchMode, SearchType } from './searches';

export type Text = string | Record<string, string>; // with plural forms, see panel/i18n.js
export type Language = Record<string, Text>;
export type TextVars = Record<string, string | number>;
export interface StringPack { locale: string; language: string; strings: Language; fallback: Language; }
export interface Translator { tr(key: string, vars?: TextVars): string; and(list: string[]): string; }

interface I18nScript {
	pack(locale: string, languages: Record<string, Language>, keep?: (key: string)=> boolean): StringPack;
	translator(data: StringPack): Translator;
}

export interface QueryError { key: string; vars?: Record<string, string>; }

interface QueryScript {
	normalize(query: unknown, mode: unknown): { query: string; queryMode: SearchMode };
	check(query: string, mode: SearchMode): QueryError | null;
	plan(query: string, mode: SearchMode, type: SearchType): { error: QueryError } | { error?: undefined; query: string };
}

export const I18n: I18nScript = require('./panel/i18n.js');
export const Query: QueryScript = require('./panel/query.js'); // Joplin's search syntax, for saved searches
