import { interests } from '../shared/profile.ts'

// Small offline nearest-neighbour classifier. Fit an IDF-weighted character
// trigram index over short, labelled examples so variants can match locally.
const lessons: Record<(typeof interests)[number], string[]> = {
  Architecture: [
    'architecture',
    'architectural tours',
    'skyscrapers',
    'historic buildings',
    'skyline',
    'modern design',
    'city views',
    'observation decks',
    'tall buildings',
  ],
  Food: [
    'food',
    'restaurants',
    'dining',
    'deep dish pizza',
    'foodie',
    'great meals',
    'coffee',
    'cafes',
    'brunch',
    'street eats',
    'local cuisine',
    'bakeries',
    'dinner',
    'tacos',
    'sushi',
    'culinary',
  ],
  'Art & museums': [
    'art',
    'museums',
    'galleries',
    'public art',
    'exhibitions',
    'art institute',
    'sculptures',
    'paintings',
    'cultural exhibits',
  ],
  Outdoors: [
    'parks',
    'outdoors',
    'nature',
    'green space',
    'lakefront',
    'beaches',
    'gardens',
    'hiking',
    'waterfront trails',
    'riverwalk',
  ],
  'Live music': [
    'live music',
    'jazz',
    'concerts',
    'blues',
    'live bands',
    'live shows',
    'gigs',
    'music venues',
  ],
  Sports: ['sports', 'baseball', 'basketball', 'football', 'hockey', 'stadiums', 'cubs game'],
  Shopping: ['shopping', 'boutiques', 'thrift stores', 'shops', 'vintage stores', 'markets'],
  History: ['history', 'historical sites', 'heritage', 'old chicago', 'landmarks', 'historic sites'],
  'River cruises': [
    'river cruise',
    'cruise',
    'boat tours',
    'boat ride',
    'riverboat',
    'sightseeing boat',
    'water taxi',
  ],
  Romance: ['romance', 'romantic', 'date night', 'honeymoon', 'anniversary'],
  'Local spots': [
    'local spots',
    'locals',
    'hidden gems',
    'less touristy',
    'off the beaten path',
    'non touristy',
    'neighborhood gems',
    'not touristy',
  ],
  'Family fun': [
    'family friendly',
    'kids',
    'child friendly',
    'children',
    'family fun',
    'family vacation',
    'family trip',
    'family getaway',
    'playgrounds',
    'aquarium',
    'zoo',
  ],
}
const grams = (s: string) => {
  const padded = '  ' + s.toLowerCase() + '  '
  return new Set(Array.from({ length: padded.length - 2 }, (_, i) => padded.slice(i, i + 3)))
}
const samples = interests.flatMap((tag) =>
  lessons[tag].map((s) => ({ tag, features: grams(s), words: s.split(' ').length })),
)
const weights = new Map<string, number>()
for (const s of samples) for (const gram of s.features) weights.set(gram, 1 + (weights.get(gram) ?? 0))
const weight = (f: string) => Math.log(1 + samples.length / (1 + (weights.get(f) ?? 0)))
const norm = (s: Set<string>) => Math.sqrt([...s].reduce((a, f) => a + weight(f) ** 2, 0))
const vectors = samples.map((s) => ({ ...s, length: norm(s.features) }))
export function classify(text: string) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? []
  const labels = new Set<string>()
  for (let i = 0; i < words.length; i++) {
    for (let n = 1; n <= 4 && i + n <= words.length; n++) {
      const phrase = words.slice(i, i + n).join(' ')
      if (phrase.length < 3) continue
      const input = grams(phrase),
        length = norm(input)
      let best = phrase.length < 5 ? 0.98 : phrase.length < 8 ? 0.74 : 0.68,
        match = ''
      for (const s of vectors) {
        if (s.words !== n) continue
        let product = 0
        for (const f of s.features) if (input.has(f)) product += weight(f) ** 2
        const score = product / (s.length * length)
        if (score > best) {
          best = score
          match = s.tag
        }
      }
      if (match) labels.add(match)
    }
  }
  return [...labels]
}
