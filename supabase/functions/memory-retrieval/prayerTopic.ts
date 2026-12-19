// A request for help praying does not, by itself, identify a private prayer.
// Require a shared topic, with whole words in English and Spanish.
const general = new Set((
  'pray prayer prayers praying prayed about help would could should please today guide teach how what when where why can ' +
  'the for from with and that this your you did have was were our remember saved ' +
  'orar oro oré orando orado oración oraciones rezar rezo recé ayuda ayúdame quiero puedes por para sobre cómo qué ' +
  'una uno los las con del que mis sus hoy dios señor god lord amen amén'
).split(' '));
function words(text: string) {
  return text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
export function matchesPrayerTopic(question: string, content: string): boolean {
  const available = new Set(words(content));
  return words(question).some(word => (word.length > 2 || word === 'fe') && !general.has(word) && available.has(word));
}
