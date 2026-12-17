// Place IDs bind the public visitor notes to existing map points. Service
// windows are intentionally distinct from the building's opening hours.
export type Visitor = {
  label: string
  site: string
  detail: string
  preview: string
  duration: number
  keywords: string
  related?: string
  earliest?: number
  closed?: number[]
  maxGroup?: number
  minAge?: number
  allAges?: boolean
  entry?: 'Free entry' | 'Tickets' | 'Class' | 'Dining' | 'Shop'
  booking?: string
  hours?: string
  kitchen?: string
  dinner?: boolean
  indoorMonths?: number[]
  season?: [string, string]
  adultFrom?: number
  menu?: string
}
// Preserve old pin IDs for trip backups. A moved venue must never be
// recommended using a stale name, point or opening schedule from the map.
export const retiredSites = new Map([
  [
    'node/10958109386',
    {
      reason: 'The museum moved to Wisconsin. Choose a different Chicago stop.',
      source: 'https://www.pritzkermilitary.org/visit/plan-your-visit',
    },
  ],
])
export const checked = '17 Dec 2026'
const records: Visitor = {
  label: 'Reckless Records',
  site: 'https://www.reckless.com/visit.php',
  entry: 'Shop',
  keywords: 'music vinyl record store new used LPs CDs albums',
  related: 'record collectors crate digging',
  detail: 'New and used music · Check stock before traveling',
  preview: 'new and used records',
  duration: 40,
  hours: 'Mo-Su 10:00-19:00',
}
export const visitors: Record<string, Visitor> = {
  'poi/node/2819285778': { ...records, label: 'Reckless Records · Loop' },
  'poi/node/3570222098': { ...records, label: 'Reckless Records · Wicker Park' },
  'poi/node/3570222693': {
    label: 'Shuga Records · Wicker Park',
    site: 'https://www.shugarecords.com/pages/about-us',
    entry: 'Shop',
    keywords: 'independent music vinyl record store new used albums',
    related: 'record collectors crate digging',
    detail: 'Independent record store · Check stock before traveling',
    preview: 'independent record shopping',
    duration: 45,
    hours: 'Mo-Su 10:00-19:00',
  },
  'poi/node/7832587077': {
    label: 'Central Camera',
    site: 'https://centralcamera.com/services/',
    entry: 'Shop',
    keywords: 'camera film photography lenses used shop digital equipment',
    related: 'vintage cameras analogue analog photo collectors',
    detail: 'New and used cameras · Ask about current stock',
    preview: 'film and secondhand cameras',
    duration: 35,
  },
  'way/764578897': {
    label: 'McCormick Tribune Ice Rink',
    site: 'https://chicago.gov/city/en/depts/dca/supp_info/millennium_park_ice_rink.html',
    keywords: 'outdoor ice skating rink winter',
    related: 'winter sports skating lessons',
    entry: 'Tickets',
    detail: 'Outdoor rink · Nov 20, 2026 through Jan 31, 2027 · Weather permitting',
    booking: 'Reserve a session. Check skate rental and session fees.',
    preview: 'seasonal ice skating at Millennium Park',
    hours: 'Mo-Su 11:00-22:30',
    duration: 60,
    season: ['2026-11-20', '2027-01-31'],
  },
  'node/11819974912': {
    label: '10pin Bowling Lounge',
    site: 'https://www.10pinchicago.com/location/10pin-bowling-lounge/',
    keywords: 'bowling lounge games lanes',
    related: 'indoor sports game night',
    preview: 'bowling near the river',
    detail: 'Ages 21+ from 8 PM · Check lane availability',
    entry: 'Tickets',
    duration: 60,
    hours: 'Mo-Tu 12:00-23:00; We-Th 12:00-24:00; Fr 12:00-01:00; Sa 10:00-01:00; Su 10:00-22:00',
    adultFrom: 1200,
  },
  'node/9672989780': {
    label: 'Francesca’s on Chestnut',
    site: 'https://www.miafrancesca.com/location/mia-francesca-chestnut/',
    keywords: 'italian dinner restaurant pasta',
    preview: 'Italian dining in the Gold Coast',
    detail: 'Italian restaurant · Check reservations',
    entry: 'Dining',
    dinner: true,
    duration: 75,
    hours: 'Su-Th 11:30-21:30; Fr-Sa 11:30-22:00',
  },
  'way/741288432': {
    label: 'Pier Park',
    site: 'https://navypier.org/plan-your-visit/buy-tickets/pier-park/',
    keywords: 'amusement rides ferris wheel lakefront',
    related: 'skyline views family',
    detail: 'Centennial Wheel · Other rides depend on season and weather',
    preview: 'the observation wheel on Navy Pier',
    earliest: 660,
    entry: 'Tickets',
    duration: 45,
  },
  'node/8561339618': {
    label: 'Cindy’s Rooftop',
    site: 'https://cindysrooftop.com/contact',
    menu: 'https://cindysrooftop.com/dinner-menu',
    keywords: 'rooftop terrace dinner restaurant bar skyline panorama lake views',
    related: 'sunset photography romantic date cocktails',
    preview: 'an all-ages rooftop overlooking Millennium Park',
    detail: 'All ages · Dinner menu · Check private event closures',
    duration: 75,
    allAges: true,
    entry: 'Dining',
    dinner: true,
    hours: 'Mo-Th 11:00-23:00; Fr 11:00-24:00; Sa 10:00-24:00; Su 10:00-23:00',
    booking: 'Indoor reservations encouraged. For more than ten, contact events.',
  },
  'node/6300569033': {
    label: 'Raised',
    site: 'https://www.raisedbarchicago.com/faqs',
    keywords: 'rooftop bar dinner restaurant small plates cocktails river views',
    related: 'nightlife city lights',
    preview: 'a rooftop bar for ages 21+',
    detail: 'Ages 21+ · Kitchen closes at 10 PM',
    duration: 75,
    minAge: 21,
    entry: 'Dining',
    dinner: true,
    hours: 'Tu-Th 16:00-23:00; Fr-Sa 16:00-24:00',
    kitchen: 'Tu-Sa 16:00-22:00',
    booking: 'Selected tables take reservations. Walk-ins depend on capacity.',
  },
  'way/73747639': {
    label: 'Pancho’s Rooftop Cantina',
    site: 'https://www.panchoschicago.com/rooftop-experience',
    keywords: 'mexican tacos rooftop restaurant cantina dinner bar',
    related: 'terrace skyline',
    preview: 'a seasonal rooftop with tacos',
    detail: 'Seasonal terrace · Indoors in January and February · Confirm age rules',
    duration: 75,
    entry: 'Dining',
    dinner: true,
    indoorMonths: [1, 2],
    hours: 'Su 13:00-23:00; Tu 16:00-23:00; We-Fr 15:00-24:00; Sa 13:00-24:00',
    kitchen: 'Su 13:00-21:45; Tu 16:00-21:45; We-Fr 15:00-22:45; Sa 13:00-22:45',
    booking: 'Check rooftop access and weather before booking.',
  },
  'poi/node/11175371050': {
    label: 'Knuckleheads Boxing & Family Fitness',
    site: 'https://knuckleheadsboxing.com/faqs/',
    keywords: 'boxing kickboxing gym group class fitness workout lessons training',
    related: 'beginner exercise sports',
    preview: 'an all-ages boxing class',
    detail: 'All ages · Group classes · Confirm the actual class time',
    duration: 45,
    allAges: true,
    entry: 'Class',
    booking: 'Check class space, equipment and drop-in pricing with the gym.',
  },
  'poi/node/10013419824': {
    label: 'Rotofugi',
    site: 'https://rotofugi.com/',
    keywords:
      'designer toy store plush blind boxes art gallery collectible figures character illustration pop',
    related: 'cute kawaii stuffed animals dolls gifts',
    preview: 'designer toys and a free gallery',
    detail: 'Designer toys · Free gallery admission',
    duration: 45,
    entry: 'Free entry',
    hours: 'Mo-Su 10:00-18:00',
  },
  'poi/node/2339794299': {
    label: 'Graham Crackers Comics · Loop',
    site: 'https://www.grahamcrackers.com/store/chicago-loop',
    keywords: 'comics manga graphic novels books back issues',
    related: 'illustration superheroes collectors cartoons',
    preview: 'a Loop comic shop with graphic novels and manga',
    detail: 'Comics, manga and graphic novels',
    duration: 35,
    entry: 'Shop',
    hours: 'Mo-Fr 10:00-19:00; Sa-Su 11:00-18:00',
  },
  'poi/node/10873137224': {
    label: 'American Girl Chicago',
    site: 'https://www.americangirl.com/pages/retail-chicago',
    keywords: 'doll toy shop dolls salon accessories play gifts',
    related: 'cute keepsakes miniature collectors',
    preview: 'dolls and a doll salon',
    detail: 'Dolls and accessories · Salon times vary',
    duration: 45,
    entry: 'Shop',
    booking: 'Book salon services or dining separately.',
  },
  'poi/node/1490113557': {
    label: 'Dice Dojo',
    site: 'https://www.chicagolandgames.com/about-us',
    keywords: 'board games demo library tabletop cards magic gathering shop',
    related: 'strategy social games puzzles game night',
    preview: 'a board game shop with a demo library',
    detail: 'Demo games · Check event times',
    duration: 60,
    entry: 'Shop',
  },
  'node/10945307458': {
    label: 'Color Factory Chicago',
    site: 'https://www.colorfactory.co/faq',
    keywords: 'immersive interactive art color exhibits museum',
    related: 'photography playful creative installations',
    preview: 'interactive art and color installations',
    detail: 'Under 18s need an adult · Allow 60–90 minutes',
    duration: 90,
    entry: 'Tickets',
    booking: 'Buy ahead and check your entry time.',
  },
  'node/7874287865': {
    label: 'Chicago Children’s Museum',
    site: 'https://www.chicagochildrensmuseum.org/hours-tickets-and-faq',
    keywords: 'children kids museum play family hands on',
    related: 'interactive learning creative',
    preview: 'hands-on play for children',
    detail: 'Last entry one hour before closing · Hours vary',
    duration: 120,
    entry: 'Tickets',
    booking: 'Check the date and admission options.',
  },
  'relation/17430414': {
    label: 'Shedd Aquarium',
    site: 'https://www.sheddaquarium.org/plan-a-visit/get-tickets',
    keywords: 'aquarium fish marine aquatic wildlife underwater',
    related: 'ocean animal conservation sea life',
    preview: 'aquatic life at Museum Campus',
    detail: 'Aquarium · Check dated admission',
    duration: 120,
    entry: 'Tickets',
    booking: 'Advance reservations strongly encouraged.',
  },
  'way/24825591': {
    label: 'Adler Planetarium',
    site: 'https://www.adlerplanetarium.org/plan-your-visit/',
    keywords: 'planetarium astronomy space universe planets stars sky shows',
    related: 'science stargazing galaxies telescopes',
    preview: 'astronomy exhibits and sky shows',
    detail: 'Timed admission · Check show schedules',
    duration: 120,
    entry: 'Tickets',
    booking: 'Choose a timed ticket and check which shows it includes.',
  },
  'way/24800223': {
    label: 'Museum of Contemporary Art',
    site: 'https://mcachicago.org/visit/',
    keywords: 'modern contemporary art gallery installation exhibitions sculptures',
    preview: 'contemporary galleries with a late Tuesday option',
    detail: 'Late Tuesdays · Check holiday closures',
    duration: 90,
    hours: 'Tu 10:00-21:00; We-Su 10:00-17:00',
    closed: [1],
    entry: 'Tickets',
    booking: 'Illinois residents can visit free on Tuesdays from 5 to 9 PM.',
  },
  'way/23987046': {
    label: 'Chicago History Museum',
    site: 'https://www.chicagohistory.org/visit-us/',
    keywords: 'local history museums Chicago city heritage exhibitions',
    preview: 'the history of Chicago and its people',
    detail: 'Sunday opens at noon · Check holidays and special Mondays',
    duration: 90,
    hours: 'Tu-Sa 09:30-16:30; Su 12:00-17:00',
    closed: [1],
    entry: 'Tickets',
  },
  'way/202372249': {
    label: 'National Museum of Mexican Art',
    site: 'https://nationalmuseumofmexicanart.org/visit',
    keywords: 'Mexican art Pilsen galleries exhibitions heritage culture',
    preview: 'Mexican art in Pilsen with free admission',
    detail: 'Wheelchair accessible · Main-floor galleries · Check holidays',
    duration: 90,
    hours: 'Tu-Su 10:00-17:00',
    closed: [1],
    entry: 'Free entry',
    booking: 'Check for extended hours on the first Wednesday of the month.',
  },
  'way/24800238': {
    label: 'Navy Pier',
    site: 'https://navypier.org/plan-your-visit/hours-and-admission/',
    keywords: 'pier lakefront ferris wheel rides promenade',
    related: 'waterfront views family',
    preview: 'a lakefront walk with optional rides',
    detail: 'Free entry · Paid attractions · Check youth escort rules after 5 PM Fri–Sun',
    duration: 60,
    entry: 'Free entry',
  },
}
export function visitor(id: string) {
  return Object.hasOwn(visitors, id) ? visitors[id] : undefined
}
