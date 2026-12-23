/** Languages offered for WhatsApp templates, by Meta language code. */
export const TEMPLATE_LANGUAGES = [
  ["en_US", "English (US)"], ["en_GB", "English (UK)"], ["en", "English"], ["hi", "Hindi"], ["bn", "Bengali"], ["mr", "Marathi"],
  ["te", "Telugu"], ["ta", "Tamil"], ["gu", "Gujarati"], ["kn", "Kannada"], ["ml", "Malayalam"], ["pa", "Punjabi"], ["ur", "Urdu"],
  ["es_ES", "Spanish (Spain)"], ["es", "Spanish"], ["pt_BR", "Portuguese (Brazil)"],
  ["ar", "Arabic"], ["fr", "French"], ["de", "German"], ["id", "Indonesian"], ["ms", "Malay"],
] as const;

export function languageName(code: string): string {
  return TEMPLATE_LANGUAGES.find(([value]) => value === code)?.[1] ?? code;
}

